// 写真の位置情報(EXIF GPS)の読み取りのテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const {exifGps} = require('../logic.js');
const read = name => { const b = fs.readFileSync(path.join(__dirname, 'fixtures', name)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

test('位置情報つきの写真(リトルエンディアン)から緯度経度を読む', () => {
  const p = exifGps(read('gps.jpg'));
  assert.ok(Math.abs(p.lat - (35 + 41/60 + 43.8/3600)) < 1e-6);
  assert.ok(Math.abs(p.lng - (139 + 46/60 + 12/3600)) < 1e-6);
});

test('位置情報のない写真は null', () => {
  assert.equal(exifGps(read('nogps.jpg')), null);
});

test('JPEG でないものは null', () => {
  assert.equal(exifGps(new Uint8Array([1, 2, 3, 4, 5]).buffer), null);
  assert.equal(exifGps(new ArrayBuffer(0)), null);
});

// iPhone と同じビッグエンディアン(MM)の最小の EXIF を組み立てる
function bigEndianJpeg(latRef, lat, lngRef, lng) {
  const tiff = [];
  const u16 = n => tiff.push(n >> 8 & 255, n & 255), u32 = n => { u16(n >>> 16); u16(n & 65535); };
  // ヘッダ(8) + IFD0: 個数(2)+1項目(12)+次(4) = 26 → GPS IFD は 26 から: 個数(2)+4項目(48)+次(4) = 80 → 有理数は 80 から
  tiff.push(0x4D, 0x4D); u16(42); u32(8);
  u16(1); u16(0x8825); u16(4); u32(1); u32(26); u32(0);
  u16(4);
  u16(1); u16(2); u32(2); tiff.push(latRef.charCodeAt(0), 0, 0, 0);
  u16(2); u16(5); u32(3); u32(80);
  u16(3); u16(2); u32(2); tiff.push(lngRef.charCodeAt(0), 0, 0, 0);
  u16(4); u16(5); u32(3); u32(104);
  u32(0);
  for (const v of [...lat, ...lng]) { u32(Math.round(v * 100)); u32(100); }
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff], len = app1.length + 2;
  return new Uint8Array([0xFF, 0xD8, 0xFF, 0xE1, len >> 8, len & 255, ...app1, 0xFF, 0xD9]).buffer;
}

test('ビッグエンディアン(iPhone)の写真も読める・南緯と西経はマイナス', () => {
  const p = exifGps(bigEndianJpeg('S', [33, 52, 4.5], 'W', [151, 12, 30]));
  assert.ok(Math.abs(p.lat + (33 + 52/60 + 4.5/3600)) < 1e-6);
  assert.ok(Math.abs(p.lng + (151 + 12/60 + 30/3600)) < 1e-6);
});

test('壊れた EXIF でも止まらずに null', () => {
  const b = new Uint8Array(bigEndianJpeg('N', [35, 0, 0], 'E', [139, 0, 0]));
  assert.equal(exifGps(b.slice(0, 40).buffer), null);
});
