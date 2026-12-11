// node --test tests/  (폴더 기능의 순수 함수 시험)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCOPE_ROOT, absoluteFolderPath, relativeDirectory, trackFolder, trackInScope,
  buildFolderTree, flattenFolders, scopeCrumbs, validateFolderName, safeFolderName,
  uniqueFileName, remapFolderPath, planSplitByArtist
} from '../resources/js/player/folders.js';

const ROOT = 'C:\\Users\\me\\Music';
const t = (path, extra = {}) => ({ id: path, path, ...extra });
const tracks = [
  t(`${ROOT}\\a.mp3`, { artist: 'IU' }),
  t(`${ROOT}\\Drive\\b.mp3`, { artist: 'IU' }),
  t(`${ROOT}\\Drive\\c.mp3`, { artist: 'NewJeans, 250' }),
  t(`${ROOT}\\Drive\\Night\\d.mp3`),
  t('C:/Users/me/Music/Workout/e.mp3')
];

test('paths', () => {
  assert.equal(absoluteFolderPath(ROOT, 'Drive/Night'), `${ROOT}\\Drive\\Night`);
  assert.equal(absoluteFolderPath(`${ROOT}\\`, ''), ROOT);
  assert.equal(relativeDirectory(`${ROOT}\\drive`, ROOT.toUpperCase()), 'drive');
  assert.equal(relativeDirectory('D:\\Other', ROOT), null);
  assert.equal(trackFolder(tracks[3], ROOT), 'Drive\\Night');
  assert.equal(trackFolder(tracks[4], ROOT), 'Workout');
});

test('scopes', () => {
  assert.equal(trackInScope(tracks[3], 'Drive', ROOT), true);
  assert.equal(trackInScope(tracks[3], 'drive\\night', ROOT), true);
  assert.equal(trackInScope(tracks[0], 'Drive', ROOT), false);
  assert.equal(trackInScope(tracks[0], SCOPE_ROOT, ROOT), true);
  assert.equal(trackInScope(tracks[1], SCOPE_ROOT, ROOT), false);
  assert.equal(trackInScope(tracks[1], '', ROOT), true);
  assert.deepEqual(scopeCrumbs('Drive\\Night').map(c => c.scope), ['', 'Drive', 'Drive\\Night']);
});

test('tree counts include empty folders', () => {
  const tree = buildFolderTree(tracks, ['Empty', 'Drive\\Night'], ROOT);
  assert.equal(tree.total, 5);
  assert.equal(tree.rootDirect, 1);
  const flat = flattenFolders(tree).map(f => [f.path, f.count, f.depth]);
  assert.deepEqual(flat.find(f => f[0] === 'Drive'), ['Drive', 3, 0]);
  assert.deepEqual(flat.find(f => f[0] === 'Drive\\Night'), ['Drive\\Night', 1, 1]);
  assert.deepEqual(flat.find(f => f[0] === 'Empty'), ['Empty', 0, 0]);
});

test('names', () => {
  assert.equal(validateFolderName(''), '폴더 이름을 입력해 주세요.');
  assert.notEqual(validateFolderName('a/b'), '');
  assert.notEqual(validateFolderName('CON'), '');
  assert.equal(validateFolderName('드라이브 2024'), '');
  assert.equal(safeFolderName('AC/DC'), 'AC DC');
  assert.equal(safeFolderName('...'), '기타');
  const taken = new Set(['song.mp3', 'song (2).mp3']);
  assert.equal(uniqueFileName('Song.mp3', taken), 'Song (3).mp3');
  assert.equal(uniqueFileName('new.mp3', taken), 'new.mp3');
});

test('remap after rename', () => {
  assert.equal(remapFolderPath('Drive\\Night', 'Drive', 'Car'), 'Car\\Night');
  assert.equal(remapFolderPath('drive', 'Drive', 'Car'), 'Car');
  assert.equal(remapFolderPath('Other', 'Drive', 'Car'), 'Other');
  assert.equal(remapFolderPath(SCOPE_ROOT, 'Drive', 'Car'), SCOPE_ROOT);
});

test('split by artist only takes direct tracks with a tag', () => {
  const plan = planSplitByArtist(tracks, 'Drive', ROOT);
  assert.deepEqual(plan.map(p => [p.folder, p.tracks.length]), [['Drive\\IU', 1], ['Drive\\NewJeans', 1]]);
});
