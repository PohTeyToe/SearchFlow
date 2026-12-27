const {chromium}=require('playwright'), fs=require('fs');
(async()=>{
const width=Number(process.argv[2]), mobile=width===390;
const browser=await chromium.launch();
const p=await browser.newPage({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile});
p.setDefaultTimeout(8000);
fs.mkdirSync('images',{recursive:true});
const log=(...args)=>{console.log(...args);fs.appendFileSync('images/log.txt',args.join(' ')+'\n')};
const wait=ms=>p.waitForTimeout(ms), problems=[];
const check=(x,msg)=>{if(!x){problems.push(msg);log('Problem',msg)}};
const button=name=>p.getByRole('button',{name}), link=name=>p.getByRole('link',{name,exact:true});
const shot=async(name,delay=1600)=>{
  await wait(delay);
  const body=await p.locator('body').innerText();
  const size=await p.evaluate(()=>[document.body.scrollWidth,document.documentElement.scrollWidth]);
  log(name,p.url(),size,body.slice(0,1350));
  check(size.every(n=>n<=width),name+' page overflow');
  check(!/NaN|High Risk|Users at Risk|demo score [0-9]+%/i.test(body),name+' label');
  await p.screenshot({path:'images/'+name+'.png',animations:'disabled'});
};
const table=async(name)=>{
  const info=await p.locator('table').first().evaluate(t=>({content:t.scrollWidth,container:t.parentElement.clientWidth,right:t.querySelector('th:last-child').getBoundingClientRect().right}));
  log(name,JSON.stringify(info));
  check(info.content<=info.container+1&&info.right<=width,name+' clipped');
};
const nav=async name=>{
 if(mobile) await button('Open menu').click();
 await link(name).click();
 await wait(600);
};
try{
 p.on('pageerror',e=>{log(e.message);problems.push(e.message)});
 p.on('console',m=>{if(m.type()==='error')log(m.text().slice(0,500))});
 await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:5173/')?r.continue():r.abort());
 await p.goto('http://127.0.0.1:5173/',{timeout:30000});
 await p.getByText('gap to booking target',{exact:true}).waitFor({timeout:30000});
 await shot('dashboard',3200);
 const gap=await p.locator('h1').filter({hasText:'$'}).first().innerText();
 await p.keyboard.press('Control+k');await shot('assistant',650);
 await p.getByText('Show conversion funnel',{exact:true}).click();
 await p.getByText(/last 7 days as of/i).first().waitFor();
 await shot('answer',650);
 check((await p.getByTestId('palette-overlay').innerText()).includes(gap),'dashboard vs assistant gap');
 await p.keyboard.press('Escape');await p.getByTestId('palette-overlay').waitFor({state:'detached'});
 if(mobile){
  await button('Open menu').tap();await wait(500);
  check(await link('Users').isVisible(),'Strict Mode');
  await p.keyboard.press('Escape');await wait(300);
  check(await button('Open menu').evaluate(el=>el===document.activeElement),'focus');
 }
 await nav('Users');
 await shot('users');await table('users');
 const search=p.getByPlaceholder(/search users/i);
 await search.fill('no-such-user'); await button('Clear filters').click();
 await button('Inactive').click();await button(/^All$/).click();
 await button(/^Demo score$/i).click();await button(/^Demo score$/i).click();
 await search.fill('user_1118');await wait(350);
 if(!await link('user_1118').count()) await search.fill('user_1008');
 await p.getByRole('link',{name:/user_/i}).first().click();
 await p.getByText('Recent Search History').waitFor();await shot('profile',2400);
 const gauge=await p.locator('svg[viewBox="0 0 140 82"]').evaluate(svg=>{
   const label=svg.parentElement.querySelector('span.block');
   return {plotBottom:svg.getBoundingClientRect().bottom, labelTop:label.getBoundingClientRect().top, text:label.innerText};
 });
 log('gauge',JSON.stringify(gauge));
 check(gauge.labelTop>=gauge.plotBottom-0.1 && /demo score/.test(gauge.text),'label overlaps arc');
 await p.getByText('Recent Search History').evaluate(e=>e.scrollIntoView({block:'start'}));await p.evaluate(()=>scrollBy(0,-95));
 await shot('history',800);await table('history');
 await button(/what does this mean/i).click();await shot('rules',500);
 await nav('Metrics');
 await p.getByText(/Simulated record count/i).waitFor();
 await shot('metrics');
 log('issues',JSON.stringify(problems)); if(problems.length)throw Error(problems.join(' '));
} catch(e) {await shot('failure',300);throw e}
finally{await browser.close()}
})()
