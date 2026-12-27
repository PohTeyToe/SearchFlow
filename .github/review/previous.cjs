const {chromium}=require('playwright');
(async()=>{
  require('fs').mkdirSync('images',{recursive:true});
  const width=Number(process.argv[2]), mobile=width===390, browser=await chromium.launch();
  const p=await browser.newPage({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile});
  try{
    await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:5174/')?r.continue():r.abort());
    for(const [name,route] of Object.entries({profile:'users/user_1118',users:'users',metrics:'metrics'})){
      await p.goto('http://127.0.0.1:5174/'+route);
      await p.locator('table').first().waitFor();
      await p.waitForTimeout(2200);
      await p.screenshot({path:'images/previous-'+name+'.png'});
      if(name==='profile'){
        await p.getByText('Recent Search History').evaluate(e=>e.scrollIntoView({block:'start'}));await p.evaluate(()=>scrollBy(0,-95));
        await p.waitForTimeout(750);
        console.log('old history overflow in px:',await p.locator('table').first().evaluate(t=>t.scrollWidth-t.parentElement.clientWidth));
        await p.screenshot({path:'images/previous-history.png'});
      }
    }
  }finally{await browser.close()}
})()
