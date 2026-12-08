const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
 const browser = await chromium.launch({headless:true});
 const results=[];
 for(const width of [1440,390,320]) {
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())});
  for(const path of ['/','/how-it-works/','/pilot/','/about/','/privacy/']) {
   const response=await page.goto('https://schoolstub.com'+path,{waitUntil:'networkidle'});
   assert.equal(response.status(),200);
   const body=await page.locator('body').innerText();
   if(path!=='/privacy/') assert.match(body,/built for the pilot/i);
   else assert.match(body,/Twilio/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`overflow ${width} ${path}`);
   assert.equal(await page.locator('img').evaluateAll(imgs=>imgs.some(i=>!i.complete||i.naturalWidth===0)),false);
   if(path==='/') {
    await page.getByText('Are parent texts included?',{exact:true}).click();
    await page.getByText('Yes. Parent arrival and departure texts are built for the pilot.',{exact:false}).waitFor({state:'visible'});
    await page.getByRole('button',{name:'Enlarge screenshot',exact:true}).first().click();
    await page.locator('#screenshot-dialog').waitFor({state:'visible'});
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#screenshot-dialog').isVisible(),false);
    await page.getByRole('link',{name:'Ask about the free pilot',exact:true}).first().click();
    assert.match(page.url(),/\/pilot\/#contact$/);
    await page.locator('form[data-contact-form]').waitFor({state:'visible'});
   }
   results.push({width,path,status:response.status()});
  }
  assert.deepEqual(errors,[],`browser errors ${width}`);
  await page.close();
 }
 await browser.close();
 console.log(JSON.stringify({passed:results.length,results}));
})().catch(e=>{console.error(e);process.exit(1)});
