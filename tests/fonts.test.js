'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const test=require('node:test');
const rules=require('../web/saver-schedule.js');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
test('font allowlist preserves legacy display settings and rejects CSS/URLs',()=>{
  const legacy={theme:'dark',nightFrom:'22:30',nightTo:'08:00',saverDelay:0,saverMode:'always'};
  assert.equal(rules.normalize(legacy).font,'system');
  for(const font of ['system','inter','arial','verdana']){
    const result=rules.normalize({...legacy,font});
    assert.equal(result.font,font);assert.equal(result.theme,'dark');assert.equal(result.saverDelay,0);assert.equal(result.saverMode,'always');
    assert.ok(rules.validFont(font));assert.ok(rules.fontOptions().includes('value="'+font+'"'));
  }
  for(const font of [null,undefined,{},[],true,42,'','Inter','url(https://other.invalid/font)','inter; color:red'])assert.equal(rules.normalize({font}).font,'system');
});
test('Inter is pinned, licensed, same-origin and lazy with a nonblocking fallback',()=>{
  const file=fs.readFileSync(path.join(__dirname,'../web/fonts/inter-v4.1-693b77d4.woff2'));
  assert.equal(file.subarray(0,4).toString(),'wOF2');
  assert.equal(crypto.createHash('sha256').update(file).digest('hex'),'693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3');
  assert.match(read('web/fonts/Inter-LICENSE.txt'),/SIL OPEN FONT LICENSE Version 1.1/);
  const css=read('web/style.css');assert.match(css,/font-display:swap/);assert.match(css,/src:url\("\/fonts\/inter-v4\.1-693b77d4\.woff2"\)/);
  assert.match(css,/:root\[data-font="inter"\]/);assert.ok(!css.includes('fonts.googleapis.com'));
  for(const file of ['web/index.html','web/tablet.html'])assert.ok(!read(file).match(/rel="preload"[^>]+(?:woff|font)/));
});
test('normal and tablet font selection use their existing separate settings',()=>{
  const app=read('web/app.js'),tablet=read('web/tablet.js'),admin=read('web/tablet-admin.js');
  assert.match(app,/font:\$\('fontChoice'\)\.value/);assert.match(app,/setAttribute\('data-font',displayPrefs.font\)/);
  assert.match(admin,/f.font.value=d.font/);assert.match(admin,/display:\{font:f.font.value/);
  assert.match(tablet,/setAttribute\('data-font',prefs.font\)/);
  assert.match(read('web/index.html'),/id="fontChoice"/);
});
