import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=async name=>JSON.parse(await readFile(path.join(root,name),'utf8'));
const config=await read('profile.config.json');
const offline=process.argv.includes('--offline');
const xml=value=>String(value).replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'})[c]);
if(!/^[a-z\d][a-z\d-]{0,38}$/i.test(config.username))throw new Error('Invalid GitHub username');
const account=`https://github.com/${config.username}`;
async function api(endpoint){
 const headers={Accept:'application/vnd.github+json','User-Agent':'Miladves-Profile','X-GitHub-Api-Version':'2022-11-28'};
 if(process.env.GITHUB_TOKEN)headers.Authorization=`Bearer ${process.env.GITHUB_TOKEN}`;
 const r=await fetch(`https://api.github.com${endpoint}`,{headers,signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw new Error(`GitHub ${r.status}: ${endpoint}. Mevcut dosyalar değiştirilmedi.`);
 return r.json();
}
function calendarFromHTML(html,from,to){
 const tips=new Map();
 for(const m of html.matchAll(/<tool-tip\b([^>]*)>([\s\S]*?)<\/tool-tip>/g)){
  const id=m[1].match(/\bfor="([^"]+)"/)?.[1];
  const text=m[2].replace(/<[^>]*>/g,'');
  const n=text.match(/([\d,]+) contributions?\b/i);
  if(id&&(n||/\bNo contributions?\b/i.test(text)))tips.set(id,n?Number(n[1].replaceAll(',','')):0);
 }
 const days=[];
 for(const m of html.matchAll(/<td\b([^>]*\bdata-date="[^"]+"[^>]*)>/g)){
  const attrs=Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(a=>[a[1],a[2]]));
  if(attrs['data-date']<from||attrs['data-date']>to)continue;
  if(!tips.has(attrs.id))throw new Error('Katkı gününün sayısı doğrulanamadı.');
  days.push({date:attrs['data-date'],count:tips.get(attrs.id),level:Number(attrs['data-level'])});
 }
 if(days.length<350)throw new Error('GitHub katkı takvimi eksik. Mevcut dosyalar değiştirilmedi.');
 return days.sort((a,b)=>a.date.localeCompare(b.date));
}
async function fetchData(){
 const user=await api(`/users/${config.username}`);
 const repos=[];
 for(let page=1;;page++){
  const r=await api(`/users/${config.username}/repos?per_page=100&type=owner&sort=full_name&page=${page}`);
  repos.push(...r);if(r.length<100)break;
 }
 const originals=repos.filter(r=>!r.fork&&r.name.toLowerCase()!==config.username.toLowerCase());
 const languages={};
 for(let i=0;i<originals.length;i+=4){
  const maps=await Promise.all(originals.slice(i,i+4).map(r=>api(`/repos/${config.username}/${encodeURIComponent(r.name)}/languages`)));
  for(const map of maps)for(const[n,b]of Object.entries(map))languages[n]=(languages[n]||0)+b;
 }
 const today=new Date().toISOString().slice(0,10);
 const from=new Date(Date.parse(today)-364*86400000).toISOString().slice(0,10);
 const responses=await Promise.allSettled([
  api(`/search/commits?q=author:${config.username}&per_page=1`),
  api(`/search/issues?q=author:${config.username}+type:pr&per_page=1`),
  api(`/search/issues?q=author:${config.username}+type:issue&per_page=1`)
 ]);
 const [commits,prs,issues]=responses.map(r=>r.status==='fulfilled'&&!r.value.incomplete_results?r.value.total_count:null);
 const response=await fetch(`https://github.com/users/${config.username}/contributions?from=${from}&to=${today}`,{headers:{'User-Agent':'Miladves-Profile'},signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error(`Katkı takvimi alınamadı: ${response.status}`);
 const contributions=calendarFromHTML(await response.text(),from,today);
 return {username:user.login,updated:today,created:user.created_at.slice(0,10),followers:user.followers,publicRepos:user.public_repos,originalRepos:originals.length,stars:originals.reduce((s,r)=>s+r.stargazers_count,0),forks:originals.reduce((s,r)=>s+r.forks_count,0),languages,commits,prs,issues,contributions,repositories:repos.map(r=>({name:r.name,url:r.html_url,fork:r.fork,language:r.language,stars:r.stargazers_count,forks:r.forks_count})).sort((a,b)=>a.name.localeCompare(b.name))};
}
const data=offline?await read('data/github.json'):await fetchData();
const avatar=await read('data/avatar-pixels.json');
if(data.username.toLowerCase()!==config.username.toLowerCase())throw new Error('Snapshot user mismatch');
for(const r of config.repositories)if(!data.repositories.some(a=>a.name===r.name))throw new Error(`Repository not found: ${r.name}`);
const text=(x,y,value,size,fill,anchor='start',extra='')=>`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" ${extra}>${xml(value)}</text>`;
const rect=(x,y,w,h,fill,rx=3)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
const palettes={dark:{text:'#F0F6FC',muted:'#A7B1BB',off:'#212830',line:'#30363D',main:'#A855F7',bright:'#C084FC',deep:'#6B21A8',bg:'#0d1117'},light:{text:'#1F2328',muted:'#59636E',off:'#EFF2F5',line:'#D1D9E0',main:'#9333EA',bright:'#7E22CE',deep:'#581C87',bg:'#ffffff'}};

function purpleHex(hex){
 if(hex.length!==7)return hex;
 const v=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255),max=Math.max(...v),min=Math.min(...v),delta=max-min;
 if(delta<.08)return hex;
 let hue=max===v[0]?(v[1]-v[2])/delta:max===v[1]?(v[2]-v[0])/delta+2:(v[0]-v[1])/delta+4;
 hue=(hue*60+360)%360;
 if(hue>28&&hue<325)return hex;
 const l=(max+min)/2,s=delta/(1-Math.abs(2*l-1));
 const c=(1-Math.abs(2*l-1))*s,h=272/60,x=c*(1-Math.abs(h%2-1)),m=l-c/2;
 const rgb=h<5?[x,0,c]:[c,0,x];
 return '#'+rgb.map(n=>Math.round((n+m)*255).toString(16).padStart(2,'0')).join('').toUpperCase();
}
const recolor=svg=>svg.replace(/#[\da-fA-F]{6}\b/g,purpleHex);
function topGroups(svg){
 const groups=[];let depth=0,start=0;
 for(const m of svg.matchAll(/<\/?g\b[^>]*>/g)){
  if(m[0].startsWith('</')){depth--;if(!depth)groups.push({start,end:m.index+m[0].length,raw:svg.slice(start,m.index+m[0].length)});}
  else{if(!depth)start=m.index;if(!m[0].endsWith('/>'))depth++;}
 }
 return groups;
}
function children(group){
 const inner=group.slice(group.indexOf('>')+1,group.lastIndexOf('</g>'));
 const result=[];let depth=0,start=0;
 const re=/<\/?([a-zA-Z][\w:-]*)\b[^>]*>/g;
 for(const m of inner.matchAll(re)){
  const tag=m[0];if(tag.startsWith('</')){depth--;if(!depth)result.push(inner.slice(start,m.index+tag.length));}
  else{if(!depth)start=m.index;if(tag.endsWith('/>')){if(!depth)result.push(tag);}else depth++;}
 }
 return result;
}
function header(title,right,p,width=1280){
 return rect(36,36,9,9,p.deep,2)+rect(47,36,9,9,p.bright,2)+rect(36,47,9,9,p.bright,2)+rect(47,47,9,9,p.main,2)+text(72,56,title,29,p.text)+text(width-36,54,right,20,p.muted,'end');
}
const font={
 M:['101','111','111','101','101','101','101'],I:['111','010','010','010','010','010','111'],L:['100','100','100','100','100','100','111'],A:['010','101','101','111','101','101','101'],D:['110','101','101','101','101','101','110'],V:['101','101','101','101','101','101','010'],E:['111','100','100','110','100','100','111'],S:['111','100','100','111','001','001','111']
};
function hero(p){
 let result='<g transform="translate(0 0)">';
 const shades=p.bg==='#0d1117'?[p.off,'#20132B','#341946','#4F246C','#71379A','#9B56CB','#C084F0','#EAD1FF']:[p.off,'#E7DAF2','#CFB4E3','#B28CD0','#9463B6','#77419D','#5D2984','#421A63'];
 for(let y=0;y<40;y++){
  result+=`<g class="pic" style="animation-delay:${(y*.019).toFixed(2)}s">`;
  for(let x=0;x<40;x++){
   const i=(y*40+x)*4,l=.2126*avatar.pixels[i]+.7152*avatar.pixels[i+1]+.0722*avatar.pixels[i+2];
   const shade=l<10?0:Math.max(1,Math.min(7,Math.floor(Math.pow(Math.min(1,l/155),.65)*7)));
   result+=rect((36+x*8.7).toFixed(1),(36+y*8.7).toFixed(1),7.6,7.6,shades[shade],1.4);
  }result+='</g>';
 }
 result+=text(435,66,`@${config.username.toLowerCase()}`,25,p.bright)+text(1238,66,`GITHUB SINCE ${data.created.slice(0,4)}`,20,p.muted,'end');
 const name=config.displayName.toUpperCase();
 for(let y=0;y<7;y++)for(let x=0;x<31;x++){
  const letter=Math.floor(x/4),col=x%4,on=col<3&&font[name[letter]]?.[y]?.[col]==='1';
  result+=`<g ${on?`class="name" style="animation-delay:${(.4+letter*.12).toFixed(2)}s"`:''}>${rect(435+x*26,99+y*26,22,22,on?(y<3?p.bright:p.main):p.off,3)}</g>`;
 }
 result+=`<g class="in" style="animation-delay:.45s">${text(435,335,config.title,36,p.text)}${text(436,378,config.subtitle,24,p.muted)}</g>`;
 result+=rect(36,419,1208,2,p.line,0)+'</g>';return result;
}
function about(original,p){
 const texts=[
 ['Frontend first. I obsess over the last few pixels.',config.about[0]],
 ['I build APIs for dashboards and marketplaces.',config.about[1]],
 ['My background is in industrial automation.',config.about[2]],
 ['I code to my own rhythm, usually after midnight.',config.about[3]],
 ['I started teaching myself to code.',config.about[4]],
 ['(HEAD -&gt; Bewrq)','(HEAD -&gt; Miladvesv)'],['after hours','side projects'],['2019',data.created.slice(0,4)]
 ];
 let s=original;for(const[from,to]of texts)s=s.replaceAll(from,to);
 return s;
}
function stack(original,p){
 const source=children(original),old=source.filter(s=>s.includes('class="flip"'));
 const known=[['JavaScript',old[1],235],['Node.js',old[4],640],['MongoDB',old[6],910]];
 const tools=config.stack;
 let s='<g transform="translate(0 819)">'+header('Tech stack','TOOLS I USE',p);
 tools.forEach((name,i)=>{
  const cx=100+i*135,k=known.find(a=>a[0]===name);
  if(k){
   const noLabel=k[1].replace(/<text\b[^>]*>[\s\S]*?<\/text>/g,'');
   s+=`<g transform="translate(${cx-k[2]} 0)">${noLabel}</g>`;
  }else{
   const colors={'Discord.js':'#5865F2',Express:p.text,EJS:'#90A93A',Handlebars:'#CF7B38',CSS:'#663399',Git:'#A855F7'};
   const words={'Discord.js':'dc',Express:'ex',EJS:'ejs',Handlebars:'{{}}',CSS:'#',Git:'git'};
   s+=`<g class="flip" style="animation-delay:${(.11+i*.14).toFixed(2)}s">${rect(cx-30,95,60,60,colors[name],8)}${text(cx,134,words[name],name==='Handlebars'?20:26,name==='Express'?p.bg:'#FFFFFF','middle')}</g>`;
  }
  s+=text(cx,199,name,name.length>9?18:21,p.text,'middle');
 });
 return s+rect(36,237,1208,2,p.line,0)+'</g>';
}
function stats(p){
 const values=[data.commits??null,data.prs??null,data.issues??null,data.stars,data.originalRepos];
 const captions=['Commits','PRs','Issues','Stars','Repos'];
 const max=Math.max(1,...values.filter(v=>v!==null));
 let s='<g transform="translate(0 1058)">'+header('GitHub stats','PUBLIC',p,630);
 values.forEach((value,i)=>{
  const x=42+i*113,rows=value?Math.max(1,Math.round(value/max*11)):0;
  for(let y=0;y<11;y++)for(let col=0;col<4;col++)s+=rect(x+col*25,320-y*20,21,16,p.off);
  for(let y=0;y<rows;y++)s+=`<g class="fall" style="animation-delay:${(i*.13+y*.06).toFixed(2)}s">${[0,1,2,3].map(c=>rect(x+c*25,320-y*20,21,16,y===rows-1?p.bright:p.main)).join('')}</g>`;
  s+=text(x+48,rows?320-(rows-1)*20-17:323,value??'N/A',30,p.text,'middle');
  s+=text(x+48,373,captions[i],21,p.muted,'middle');
 });
 s+=rect(639,36,2,338,p.line,0);return s+'</g>';
}
function languages(p){
 let all=Object.entries(data.languages).sort((a,b)=>b[1]-a[1]);
 if(all.length>5)all=[...all.slice(0,4),['Other',all.slice(4).reduce((s,[,b])=>s+b,0)]];
 const total=all.reduce((s,[,b])=>s+b,0),colors=['#f1e05a','#a91e50','#f7931e','#663399','#c1f12e'];
 const cells=all.map(([,b])=>Math.floor(b/total*100));
 let remainder=100-cells.reduce((a,b)=>a+b,0);
 const order=all.map(([,b],i)=>({i,r:b/total*100-cells[i]})).sort((a,b)=>b.r-a.r);
 for(let j=0;j<remainder;j++)cells[order[j%order.length].i]++;
 const pixels=[];cells.forEach((n,i)=>{for(let j=0;j<n;j++)pixels.push(colors[i]);});
 let s='<g transform="translate(650 1058)">'+header('Languages','BY BYTES',p,630);
 for(let i=0;i<100;i++)s+=`<g class="in" style="animation-delay:${(.06+i*.015).toFixed(2)}s">${rect(36+i%10*27,98+Math.floor(i/10)*27,23,23,pixels[i]||p.off,4)}</g>`;
 all.forEach(([name,b],i)=>{
  const pct=b/total*100,formatted=pct<.1?'<0.1%':`${pct.toFixed(1).replace(/\.0$/,'')}%`;
  s+=rect(340,118+i*50,16,16,colors[i],3)+text(369,135+i*50,name,20,p.text)+text(594,135+i*50,formatted,21,p.muted,'end');
 });return s+'</g>';
}
function streak(p){
 const days=data.contributions||[],map=new Map(days.map(d=>[d.date,d]));
 const from=days[0]?.date||data.updated,to=days.at(-1)?.date||data.updated;
 const first=Date.parse(from),sunday=first-new Date(first).getUTCDay()*86400000;
 const colors=[p.off,p.deep,'#7E22CE',p.main,p.bright];
 const total=days.reduce((s,d)=>s+d.count,0);let longest=0,run=0,best='—';
 for(const d of days){run=d.count?run+1:0;if(run>longest){longest=run;best=d.date;}}
 let current=0,index=days.length-1;if(days[index]?.count===0)index--;
 while(index>=0&&days[index].count>0){current++;index--;}
 const dateLabel=date=>new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
 let s='<g transform="translate(0 1468)">'+rect(36,0,1208,2,p.line,0)+header('Contribution streak',`${dateLabel(from)} / ${dateLabel(to)}`,p);
 let lastMonth=-1;
 for(let week=0;week<53;week++){
  const weekDate=new Date(sunday+week*7*86400000);
  if(weekDate.getTime()>=first&&weekDate.getUTCMonth()!==lastMonth&&week<51){s+=text(37+week*16,125,weekDate.toLocaleDateString('en-US',{month:'short',timeZone:'UTC'}),17,p.muted);lastMonth=weekDate.getUTCMonth();}
  for(let day=0;day<7;day++){
   const date=new Date(sunday+(week*7+day)*86400000).toISOString().slice(0,10),entry=map.get(date);
   s+=`<g ${entry?.count?'class="lit" style="animation-delay:1.1s"':''}>${rect(37+week*16,147+day*16,13,13,colors[entry?.level||0])}<title>${xml(date)}: ${entry?.count??0} contributions</title></g>`;
  }
 }
 s+=text(37,300,'Less',18,p.muted)+text(211,300,'More',18,p.muted);
 colors.forEach((c,i)=>{s+=rect(98+i*21,285,16,16,c);});
 s+=text(882,300,longest?`Best run ${dateLabel(best)}`:'Best run —',19,p.muted,'end');
 s+=rect(917,97,2,203,p.line,0);
 [['Contributions',total],['Current streak',`${current}d`],['Longest streak',`${longest}d`]].forEach(([name,value],i)=>{s+=text(952,135+i*70,name,21,p.muted)+text(1240,136+i*70,value,31,i===2?p.bright:p.text,'end');});
 return s+rect(36,340,1208,2,p.line,0)+'</g>';
}
function replaceTexts(svg,values){let i=0;return svg.replace(/(<text\b[^>]*>)[\s\S]*?(<\/text>)/g,(full,open,close)=>i<values.length?open+xml(values[i++])+close:full);}
const result=new Map();
for(const theme of ['dark','light']){
 const p=palettes[theme];
 let overview=await readFile(path.join(root,`templates/overview-${theme}.svg`),'utf8');
 const groups=topGroups(overview);
 const replacements=[hero(p),about(groups[1].raw,p),stack(groups[2].raw,p),stats(p),languages(p),streak(p),groups[6].raw];
 for(let i=groups.length-1;i>=0;i--)overview=overview.slice(0,groups[i].start)+replacements[i]+overview.slice(groups[i].end);
 const title=`${config.displayName} (@${config.username}) | Discord bots, backend development and custom tools. ${data.stars} stars · ${data.originalRepos} original repositories · ${data.followers} followers.`;
 overview=overview.replace(/<title>[\s\S]*?<\/title>/,()=>`<title>${xml(title)}</title>`);
 result.set(`overview-${theme}.svg`,recolor(overview));
 for(let i=0;i<config.repositories.length;i++){
  const entry=config.repositories[i],actual=data.repositories.find(r=>r.name===entry.name);
  let source=await readFile(path.join(root,`templates/repo-${i+1}-${theme}.svg`),'utf8');
  const desc=entry.descriptionEnglish||entry.description;
  source=replaceTexts(source,[entry.name,desc,actual.language||'Project',entry.tags.join(' / ')]);
  source=source.replace(/<title>[\s\S]*?<\/title>/,()=>`<title>${xml(`${entry.name} · ${desc} · ${actual.language||'Project'} · ${entry.tags.join(' / ')}`)}</title>`);
  source=source.replace(/(<text\b[^>]*\bx="80"[^>]*\by="47"[^>]*font-size=")26"/,(_,prefix)=>prefix+(entry.name.length>19?'22':'26')+'"');
  result.set(`repo-${i+1}-${theme}.svg`,recolor(source));
 }
 for(let i=1;i<=4;i++){
  const label=['GitHub','Projects','Stars','Followers'][i-1];
  let source=await readFile(path.join(root,`templates/nav-${i}-${theme}.svg`),'utf8');
  source=replaceTexts(source,[label]).replace(/<title>[\s\S]*?<\/title>/,()=>`<title>${label}</title>`);
  result.set(`nav-${i}-${theme}.svg`,recolor(source));
 }
 let footer=await readFile(path.join(root,`templates/footer-${theme}.svg`),'utf8');
 footer=replaceTexts(footer,['$','git push origin Miladvesv','Everything up-to-date']);
 footer=footer.replace(/<title>[\s\S]*?<\/title>/,'<title>git push origin Miladvesv · Everything up-to-date</title>');
 result.set(`footer-${theme}.svg`,recolor(footer));
}
const alts={overview:`Miladves (@${config.username}) · Discord Bots & Backend Developer · JavaScript, Node.js, Discord.js, Express, MongoDB · ${data.originalRepos} repositories · ${data.stars} stars · Contribution streak · Selected repositories`,footer:'git push origin Miladvesv · Everything up-to-date'};
const picture=(name,width='100%')=>`<picture data-name="${name}"><source media="(prefers-color-scheme: dark)" srcset="./assets/${name}-dark.svg"><img src="./assets/${name}-light.svg" align="middle" width="${width}" alt="${xml(alts[name]||name)}"></picture>`;
let html='<table><tr><td align="center">'+picture('overview');
config.repositories.forEach((r,i)=>{alts[`repo-${i+1}`]=`${r.name} · ${r.descriptionEnglish||r.description}`;html+=`<a href="${account}/${encodeURIComponent(r.name)}">${picture(`repo-${i+1}`)}</a>`;});
const links=[account,`${account}?tab=repositories`,`${account}?tab=stars`,`${account}?tab=followers`];
links.forEach((url,i)=>{alts[`nav-${i+1}`]=['GitHub','Projects','Stars','Followers'][i];html+=`<a href="${url}">${picture(`nav-${i+1}`,'25%')}</a>`;});
html+=picture('footer')+'</td></tr></table>';
const preview=`<!doctype html><html lang="tr" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Miladves — Piksel Profil</title><style>*{box-sizing:border-box}body{margin:0;background:#0d1117;color:#f0f6fc;font:14px monospace}header{max-width:1000px;margin:24px auto;display:flex;align-items:center;justify-content:space-between;padding:0 16px}button{font:inherit;cursor:pointer;border:1px solid #7e22ce;background:transparent;color:#c084fc;padding:9px 16px;border-radius:6px}main{max-width:1000px;margin:0 auto 30px;padding:8px;border:1px solid #30363d;border-radius:6px}table{width:100%;border-collapse:collapse}td{padding:0;font-size:0}picture{display:inline}img{height:auto;vertical-align:middle;max-width:100%}a{color:inherit}[data-theme=light] body{background:#fff;color:#1f2328}[data-theme=light] main{border-color:#d1d9e0}@media(max-width:600px){header{font-size:11px}main{padding:2px;margin:0;border:0}}</style></head><body><header><span>MILADVES / PİKSEL PROFİL ÖNİZLEMESİ</span><button id="theme" type="button">Açık tema</button></header><main>${html}</main><script>let theme='dark';document.getElementById('theme').onclick=()=>{theme=theme==='dark'?'light':'dark';apply()};function apply(){document.documentElement.dataset.theme=theme;document.getElementById('theme').textContent=theme==='dark'?'Açık tema':'Koyu tema';document.querySelectorAll('picture').forEach(p=>{const src='./assets/'+p.dataset.name+'-'+theme+'.svg';p.querySelector('source').srcset=src;p.querySelector('img').src=src})}apply();</script></body></html>`;
await mkdir(path.join(root,'assets'),{recursive:true});
for(const[name,content]of result)await writeFile(path.join(root,'assets',name),content);
await writeFile(path.join(root,'README.md'),html+'\n');
await writeFile(path.join(root,'preview.html'),preview+'\n');
await writeFile(path.join(root,'data/github.json'),JSON.stringify(data,null,2)+'\n');
console.log(`Örneğin düzeni korundu: ${result.size} mor SVG, README ve önizleme hazır. ${data.originalRepos} özgün repo, ${data.stars} yıldız.`);
