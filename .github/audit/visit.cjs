const {chromium}=require("playwright"),fs=require("fs");
(async()=>{
const width=Number(process.argv[2]),mobile=width===390;
const browser=await chromium.launch();
try{
const p=await browser.newPage({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile});
fs.mkdirSync("images",{recursive:true});
p.setDefaultTimeout(3000);
const wait=ms=>p.waitForTimeout(ms);
const log=x=>fs.appendFileSync("images/log.txt",x+"\n");
p.on("pageerror",e=>log(e.message));
p.on("response",r=>{if(r.status()>=400)log(r.status()+" "+r.url())});
const shot=async name=>{
await wait(1200);
log([name,p.url(),await p.evaluate(()=>document.body.scrollWidth),await p.locator("body").innerText().then(s=>s.slice(0,1600)),await p.locator('button:visible,a:visible').evaluateAll(els=>els.slice(0,25).map(e=>e.getAttribute('aria-label')||e.innerText))].join("\n"));
await p.screenshot({path:"images/"+name+".png",animations:"disabled"});
};
const click=async loc=>{try{await loc.first().click();await wait(280)}catch(e){log(e.message.slice(0,150))}};
const button=name=>click(p.getByRole("button",{name}));
const nav=async name=>{
if(mobile&&!await p.getByRole("link",{name,exact:true}).isVisible())await button(/menu|navigation|sidebar/i);
await click(p.getByRole("link",{name,exact:true}));
};
await p.goto(process.env.VISIT_URL||"https://searchflow-app.vercel.app/",{timeout:30000});
await p.getByText(/flight & hotel searches/i).first().waitFor({timeout:10000}).catch(()=>{});
await shot("dashboard");
await button(/switch to light/i);await button(/switch to dark/i);
if(!mobile){await button(/collapse sidebar/i);await button(/expand sidebar/i)}
await click(p.getByRole("link",{name:/users at high/i}));
await shot("users");
let input=p.getByPlaceholder(/search users/i);
if(await input.count()){for(let q of ["zzz","user_10",""]){await input.fill(q);await wait(400);log((await p.locator('body').innerText()).slice(0,460))}}
for(let txt of [/show 25/i,/high value/i,/at risk/i,/new user/i,/regular/i,/abandoned/i,/^all$/i,/^user id$/i,/^last active$/i,/^segment$/i,/^cancellation risk$/i]){
const l=p.getByRole('button',{name:txt});if(await l.count())await click(l);
}
await click(p.getByRole('link',{name:/user_/i}));
await shot("detail");
await p.goBack();await wait(500);
await nav("Search Analytics");await shot("search");
for(let label of ["Top Queries","Segments","Funnel"]){await click(p.getByText(label,{exact:true}));await shot(label.replace(' ',''))}
for(let name of ["Metrics","Pipelines","Settings"]){await nav(name);await shot(name)}
for(let name of ["Light","System","Dark"])await button(new RegExp("^"+name+"$","i"));
let sel=p.locator("select").first();
if(await sel.count()){for(let value of await sel.locator("option").evaluateAll(os=>os.map(o=>o.value)))await sel.selectOption(value)}
await p.reload();await shot("reload");
await p.keyboard.press("Control+k");await shot("assistant");await p.keyboard.press("Escape");
await nav("Dashboard");await wait(700);
await click(p.getByRole("link",{name:/view all users/i}));await wait(500);
log(p.url());
}finally{await browser.close()}
})()
