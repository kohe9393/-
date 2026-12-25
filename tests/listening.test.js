import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { runInNewContext } from 'node:vm';
import { parseScript, splitSentences, summarize } from '../listening/js/script.js';
import { canonical, grade, pickBlanks, sameWord, tokenize } from '../listening/js/dictation.js';
import { isDue, missedWords, record } from '../listening/js/review.js';
import { buildPack, hasAnswers, isMarked, normalizeSet, questionGroups, readPack } from '../listening/js/pack.js';
import { firstUnmarked, markSteps, setMark } from '../listening/js/marks.js';
import { examItems, grade as gradeExam, locate, timeline } from '../listening/js/exam.js';
import { byYear, daysToExam, examDay, titleOf } from '../listening/js/calendar.js';
import { dayKey } from '../js/util.js';
import { Sync, cleanRepo, defaultRepo, pending } from '../listening/js/sync.js';

// 例文はすべてこのテストのために作ったもの（過去問の文は入れない）
const APP = `# 第3問 問12
場面: 友人同士が話しています。
W: Did you pick up the tickets?
訳: チケットは受け取った？
M: I would have, but the office
   was closed. I'll go tomorrow.
訳: そうするつもりだったけど、閉まっていたんだ。明日行くよ。
Q: What did the man do?
1) He found the office closed.
2) He bought the tickets.
答: ①
# 第2問 問9
M: Where is the clock?
Q: Which picture shows the room?
答: 3`;

const EXAM = ` ○音声確認
M: This part is only for the volume check.
 第１問 音声は２回流れます。
Question No. 1

W: The cat is asleep. Please be quiet now.

  これで第１問は終わりです。
                       2
 第４問 話を聞きなさい。
Questions No. 18 to 21
First you walk to the river and
cross the bridge. Then turn left.

                       3
After that you can see the shop.
  第５問 次に進みます。
Question No. 32
Student A:
The shop is near the river.
Student B:
Nobody crosses the bridge.
  これで終わりです。
Question No. 26
①    I like the garden. It is quiet
     in the morning.
②    I like the roof.`;

test('アプリの書式：設問・選択肢・正解・訳を読み取る', () => {
  const [a, b] = parseScript(APP);
  assert.equal(a.part, 3);
  assert.equal(a.plays, 1);
  assert.equal(a.scene, '友人同士が話しています。');
  assert.deepEqual(a.sentences.map((s) => [s.sp, s.en, s.ja]), [
    ['W', 'Did you pick up the tickets?', 'チケットは受け取った？'],
    ['M', 'I would have, but the office was closed.', 'そうするつもりだったけど、閉まっていたんだ。'],
    ['M', "I'll go tomorrow.", '明日行くよ。'],
  ]);
  assert.equal(a.questions[0].prompt, 'What did the man do?');
  assert.equal(a.questions[0].answer, 1);
  assert.equal(a.questions[0].choices.length, 2);
  // 第2問の問いは音声で流れるので、文として扱い、画面には出さない
  assert.equal(b.plays, 2);
  assert.equal(b.sentences.at(-1).sp, 'Q');
  assert.equal(b.questions[0].prompt, '');
  assert.equal(b.questions[0].choices.length, 4);
});

test('試験のスクリプト：指示文とページ番号を読み飛ばす', () => {
  const items = parseScript(EXAM);
  assert.deepEqual(items.map((i) => [i.label, i.part, i.id]), [
    ['問1', 1, 'q1'],
    ['問18〜21', 4, 'q18-19-20-21'],
    ['問32', 5, 'q32'],
    ['問26', 5, 'q26'],
  ]);
  assert.deepEqual(items[1].sentences.map((s) => s.en), ['First you walk to the river and cross the bridge.', 'Then turn left.', 'After that you can see the shop.']);
  assert.deepEqual(items[2].sentences.map((s) => s.sp), ['Student A', 'Student B']);
  assert.deepEqual(items[3].sentences.map((s) => s.sp), ['①', '①', '②']);
  assert.equal(summarize(items).sentences, 10);
});

test('文の分割：短い返事は隣とまとめ、略語では切らない', () => {
  assert.deepEqual(splitSentences('OK. You need this form. Thanks!'), ['OK. You need this form. Thanks!']);
  assert.deepEqual(splitSentences('Mr. Hill called at 5:30. Can you call him back?'), ['Mr. Hill called at 5:30.', 'Can you call him back?']);
  assert.deepEqual(splitSentences('Why?'), ['Why?']);
});

test('採点：表記の違いは許し、別の語は許さない', () => {
  assert.ok(sameWord('Office', 'office'));
  assert.ok(sameWord('don’t', "don't"));
  assert.ok(sameWord("don't", 'dont'));
  assert.ok(!sameWord("we're", 'were'));
  assert.ok(!sameWord('have', 'of'));
  assert.ok(!sameWord('have', ''));
  assert.ok(sameWord('30', 'thirty'));
  assert.ok(sameWord('7:00', 'seven'));
  assert.ok(sameWord('5:30', 'five thirty'));
  assert.equal(canonical('twenty-five'), '25');
  assert.ok(sameWord('on-demand', 'on demand'));
});

test('空欄：量を守り、前に聞き逃した語は必ず入れ、人名は避ける', () => {
  const t = tokenize('I would have asked Jessica about the tickets, but the office was closed.');
  assert.equal(t.map((x) => x.text).join(''), 'I would have asked Jessica about the tickets, but the office was closed.');
  const words = t.filter((x) => x.word).length;
  assert.equal(pickBlanks(t, 'all').size, words);
  for (let seed = 1; seed < 30; seed++) {
    const picked = [...pickBlanks(t, 'few', { must: ['closed'], seed })].map((i) => t[i].text);
    assert.equal(picked.length, Math.round(words * 0.25));
    assert.ok(picked.includes('closed'));
    assert.ok(!picked.includes('Jessica'));
  }
  const blanks = new Set([2, 4]);
  const g = grade(t, blanks, { 2: 'would', 4: 'of' });
  assert.deepEqual([g.correct, g.total, g.ok, g.missed], [1, 2, false, ['have']]);
});

test('復習：翌日→3→7→15日、別々の日に2回で卒業', () => {
  const day = (n) => new Date(2027, 0, 1 + n, 12).getTime();
  assert.equal(record(null, { ok: true, now: day(0) }).due, 0); // 聞き取れた文は復習に入れない
  let s = record(null, { ok: false, missed: ['have'], now: day(0) });
  assert.ok(s.weak && !isDue(s, day(0)) && isDue(s, day(1)));
  s = record(s, { ok: true, now: day(0) }); // 同じ日の解き直し
  assert.ok(s.weak && s.run === 0 && isDue(s, day(1)));
  s = record(s, { ok: true, now: day(1) });
  assert.ok(s.weak && !isDue(s, day(3)) && isDue(s, day(4)));
  s = record(s, { ok: true, now: day(4) });
  assert.ok(!s.weak && isDue(s, day(11)) && !isDue(s, day(10)));
  s = record(s, { ok: true, now: day(11) });
  assert.ok(isDue(s, day(26)) && !isDue(s, day(25)));
  s = record(s, { ok: true, now: day(26) });
  assert.equal(s.due, 0);
  assert.deepEqual(missedWords([s, { miss: { of: 3 } }]), [['of', 3], ['have', 1]]);
});

test('取り込み用ファイル：書き出して読み戻せる。壊れたものは断る', async () => {
  const items = parseScript(APP);
  const steps = markSteps(items);
  assert.equal(steps.length, 3 + 1 + 2 + 1);
  steps.forEach((s, i) => setMark(items, s, i * 2));
  assert.equal(firstUnmarked(items), steps.length);
  assert.ok(items.every(isMarked) && items.every(hasAnswers));
  assert.deepEqual([items[0].sentences[0].start, items[0].sentences[0].end, items[0].sentences[2].end], [0, 2, 6]);
  const audio = new Uint8Array([1, 2, 3, 250]);
  const blob = buildPack({ set: { id: 'a', name: '模試', items } }, audio);
  const got = await readPack(blob);
  assert.equal(got.set.name, '模試');
  assert.deepEqual(got.set.items[0].sentences[1], items[0].sentences[1]);
  assert.deepEqual([...new Uint8Array(got.audio)], [1, 2, 3, 250]);
  assert.equal((await readPack(buildPack({ set: { items } }))).audio, null);
  assert.equal(await readPack(new Blob(['ID3 this is an mp3 file'])), null);
  await assert.rejects(readPack(blob.slice(0, 40)));
  assert.throws(() => normalizeSet({ items: [] }));
  assert.equal(normalizeSet({ items: [{ sentences: [{ en: 'Hi.' }], image: 'https://example.com/x.png' }] }).items[0].image, '');
});

test('共通の選択肢を使う設問はまとめる', () => {
  const g = questionGroups([{ no: 27 }, { no: 28, group: 'a' }, { no: 29, group: 'a' }]);
  assert.deepEqual(g.map((x) => x.questions.map((q) => q.no)), [[27], [28, 29]]);
});

test('自動取り込み：置き場所の書き方と、受け取る順番', () => {
  assert.equal(defaultRepo('Taro-1.github.io'), 'Taro-1/kiku-packs');
  assert.equal(defaultRepo('localhost'), '');
  assert.equal(cleanRepo(' https://github.com/a/b.c.git '), 'a/b.c');
  assert.equal(cleanRepo('a/b'), 'a/b');
  for (const bad of ['', 'a', 'a/b/c', 'https://example.com/a/b', 'a/b?x=1']) assert.equal(cleanRepo(bad), '');
  const f = (name, sha = '1') => ({ name, path: name, sha });
  const files = [f('2023-2.kiku'), f('2025-2.kiku'), f('2025-1.kiku'), f('2024-1.kiku', '2')];
  const got = { '2025-2.kiku': { sha: '1', id: 'x' }, '2024-1.kiku': { sha: '1', id: 'y' } };
  assert.deepEqual(pending(files, got, () => true).map((x) => x.name), ['2025-1.kiku', '2024-1.kiku', '2023-2.kiku']);
  // 端末から消したものは、自分で頼んだときだけ取り直す
  assert.ok(!pending(files, got, () => false).some((x) => x.name === '2025-2.kiku'));
  assert.ok(pending(files, got, () => false, true).some((x) => x.name === '2025-2.kiku'));
});

test('自動取り込み：受け取り・失敗・解除', async (t) => {
  const item = { sentences: [{ en: 'Hi.', start: 0, end: 1 }] };
  const pack = (id) => buildPack({ set: { id, name: id, items: [item] } }, new Uint8Array([1, 2]));
  const blobs = { a: pack('one'), b: new Blob(['not a pack']), c: pack('three') };
  let files = [{ type: 'file', name: '2025.kiku', path: '2025.kiku', sha: 'a' }, { type: 'file', name: '2024.kiku', path: '2024.kiku', sha: 'b' }, { type: 'file', name: 'README.md', path: 'README.md', sha: 'r' }, { type: 'file', name: '2023.kiku', path: '2023.kiku', sha: 'c' }];
  const asked = [];
  let hook = () => {};
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  globalThis.fetch = async (url, { headers }) => {
    const path = url.replace('https://api.github.com/repos/me/packs/', '');
    asked.push(path);
    hook(path);
    if (headers.Authorization !== 'Bearer good') return new Response('{}', { status: 401 });
    return path === 'contents' ? Response.json(files) : new Response(blobs[path.split('/').pop()]);
  };
  const store = {
    settings: { sync: null },
    sets: new Map(),
    set: (id) => store.sets.get(id) || null,
    setSetting: (k, v) => (store.settings[k] = v),
    saveSet: async (set) => (store.sets.set(set.id, set), set),
  };
  const sync = new Sync(store);
  await assert.rejects(sync.connect('me/packs', 'bad'), /鍵が正しくない/);
  assert.equal(store.settings.sync, null);
  await sync.connect('me/packs', 'good');
  // 同時に呼んでも1回だけ動く。読めないファイルがあっても残りは受け取る
  assert.deepEqual(await Promise.all([sync.run(), sync.run()]), [2, 2]);
  assert.deepEqual([...store.sets.keys()], ['one', 'three']);
  assert.match(sync.state.error, /2024\.kiku/);
  asked.length = 0;
  assert.equal(await sync.run(), 0);
  assert.deepEqual(asked, ['contents']);
  // 中身が差し替わったら取り直す
  blobs.d = pack('one');
  files = files.map((f) => (f.sha === 'a' ? { ...f, sha: 'd' } : f));
  assert.equal(await sync.run(), 1);
  // 受け取っている途中で解除したら、鍵は残らない
  files = [{ ...files[0], sha: 'a' }];
  hook = (path) => path !== 'contents' && sync.disconnect();
  await sync.run();
  assert.equal(store.settings.sync, null);
});

test('Service Worker：リスニングの全ファイルをキャッシュし、互いのキャッシュを消さない', () => {
  const root = new URL('..', import.meta.url).pathname;
  const dir = join(root, 'listening');
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  const sw = readFileSync(join(dir, 'sw.js'), 'utf8');
  for (const p of [...walk(join(dir, 'js')), ...walk(join(dir, 'css'))]) assert.ok(sw.includes(`'./${relative(dir, p)}'`), `${p} が ASSETS にありません`);
  for (const [, p] of sw.matchAll(/'(\.\.?\/[^']+\.\w+)'/g)) assert.ok(existsSync(join(dir, p)), `${p} がありません`);
  // 共通部品（../js）の読み込み先も漏れなく入っている
  for (const p of walk(join(dir, 'js'))) {
    for (const [, spec] of readFileSync(p, 'utf8').matchAll(/from '([^']+)'/g)) {
      const abs = join(p, '..', spec);
      const rel = relative(dir, abs);
      assert.ok(sw.includes(`'${rel.startsWith('.') ? rel : `./${rel}`}'`), `${rel} が ASSETS にありません`);
    }
  }
  assert.match(sw, /startsWith\('kiku-'\)/);
  // ブラウザが覚えている古いファイルを、新しい版として保存しない
  const on = {};
  let saved;
  const cache = { addAll: (list) => ((saved = list), Promise.resolve()) };
  const Request = class {
    constructor(url, init) {
      Object.assign(this, { url }, init);
    }
  };
  runInNewContext(sw, { self: { addEventListener: (type, fn) => (on[type] = fn), skipWaiting() {} }, caches: { open: () => ({ then: (fn) => Promise.resolve(fn(cache)) }) }, Request });
  on.install({ waitUntil() {} });
  assert.ok(saved.length > 30 && saved.every((r) => r.cache === 'reload'));
  assert.match(readFileSync(join(root, 'sw.js'), 'utf8'), /startsWith\('mekuru-'\)/);
});

test('通しで解く：流れている問題の位置と、完答をふくむ配点', () => {
  // 大問ごとの設問数だけをまねた、中身のない問題
  const make = (counts) => {
    let no = 0;
    let t = 50;
    return counts.flatMap((n, p) =>
      Array.from({ length: n }, () => {
        no += 1;
        t += 30;
        return { id: `q${no}`, part: p + 1, plays: p < 2 ? 2 : 1, label: `問${no}`, sentences: [{ en: 'a', start: t, end: t + 5 }], questions: [{ no, choices: ['a', 'b'], answer: 1 }] };
      }),
    );
  };
  const all = (items, wrong = []) => Object.fromEntries(items.map((it) => [it.id, [wrong.includes(it.questions[0].no) ? 2 : 1]]));

  const old = make([6, 7, 6, 6, 0, 0]);
  assert.deepEqual([gradeExam(old, all(old)).point, gradeExam(old, all(old)).full], [50, 50]);
  assert.equal(gradeExam(old, all(old, [1, 25])).point, 46);

  for (const counts of [[7, 4, 6, 9, 7, 4], [8, 3, 6, 9, 7, 4]]) {
    const items = make(counts);
    assert.deepEqual([gradeExam(items, all(items)).point, gradeExam(items, all(items)).full], [100, 100]);
    assert.equal(gradeExam(items, all(items, [18])).point, 96, '問18〜21は全部正解で4点');
    assert.equal(gradeExam(items, all(items, [18, 21])).point, 96);
    assert.equal(gradeExam(items, all(items, [28])).point, 98, '問28・29は両方正解で2点');
    assert.equal(gradeExam(items, all(items, [22])).point, 99);
  }
  assert.deepEqual(gradeExam(make([8, 3, 6, 9, 7, 4]), {}).parts.map((p) => p.full), [28, 12, 18, 12, 16, 14]);
  assert.deepEqual(gradeExam(make([7, 4, 6, 9, 7, 4]), {}).parts.map((p) => p.full), [25, 16, 18, 12, 15, 14]);

  const odd = make([2, 1, 0, 0, 0, 0]);
  assert.deepEqual([gradeExam(odd, all(odd, [3])).ok, gradeExam(odd, all(odd)).full], [2, null], '知らない形式は正答数だけ');

  const rows = timeline(odd);
  assert.deepEqual(locate(rows, 10), { index: 0, now: false }, '最初の説明');
  assert.deepEqual(locate(rows, 82), { index: 0, now: true });
  assert.deepEqual(locate(rows, 108), { index: 1, now: true });
  assert.equal(locate(rows, 1000).index, -1);
  assert.deepEqual(examItems({ items: [odd[1], odd[0]] }).map((it) => it.id), ['q1', 'q2'], '流れる順');
  assert.deepEqual(examItems({ items: [odd[0], { ...odd[1], sentences: [{ en: 'a' }] }] }), [], '位置が未記録なら出さない');
});

test('試験日と年度：1月13日以降の最初の土曜日、新しい年度から順に', () => {
  const day = (y) => dayKey(examDay(y));
  assert.deepEqual([2021, 2022, 2023, 2024, 2025, 2026, 2027].map(day), ['2021-01-16', '2022-01-15', '2023-01-14', '2024-01-13', '2025-01-18', '2026-01-17', '2027-01-16']);
  assert.equal(daysToExam(new Date(2026, 11, 25, 23).getTime()), 22);
  assert.equal(daysToExam(new Date(2027, 0, 16, 9).getTime()), 0);
  assert.equal(daysToExam(new Date(2027, 0, 17).getTime()), 363, '終わったら翌年まで');

  assert.deepEqual(titleOf({ name: '共通テスト 2025年度 本試' }), { title: '2025 本試', sub: '共通テスト', year: 2025 });
  assert.deepEqual(titleOf({ name: '学校のテスト' }), { title: '学校のテスト', sub: '', year: 0 });
  const names = ['学校のテスト', 'センター試験 2006年度 本試', '共通テスト 2026年度 追試', '共通テスト 2026年度 本試'];
  assert.deepEqual(byYear(names.map((name) => ({ name }))).map((s) => titleOf(s).title), ['2026 本試', '2026 追試', '2006 本試', '学校のテスト']);
});
