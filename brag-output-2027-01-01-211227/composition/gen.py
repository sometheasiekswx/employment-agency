import json
ad=json.load(open('../work/ad.json'))['frames']
FONT='''@font-face{font-family:"LG";src:url(assets/fonts/league-gothic-latin-400-normal.woff2)}
@font-face{font-family:"OldStd";font-weight:400;src:url(assets/fonts/old-standard-tt-latin-400-normal.woff2)}
@font-face{font-family:"OldStd";font-weight:700;src:url(assets/fonts/old-standard-tt-latin-700-normal.woff2)}
@font-face{font-family:"InterA";font-weight:400;src:url(assets/fonts/inter-400.ttf)}
@font-face{font-family:"InterA";font-weight:500;src:url(assets/fonts/inter-500.ttf)}
@font-face{font-family:"InterA";font-weight:600;src:url(assets/fonts/inter-600.ttf)}'''
PAGE='''.spin{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:50% 50%}
.page{position:absolute;left:0;top:0;width:1500px;height:1000px;transform-origin:0 0;box-shadow:0 1px 3px rgba(0,0,0,.5),0 24px 70px rgba(0,0,0,.55)}
.page>img.sheet{position:absolute;left:0;top:0;width:1500px;height:1000px;display:block}
.hl{position:absolute;left:36px;top:184px;width:1428px;height:204px;display:flex;align-items:center;justify-content:center;white-space:nowrap;font-family:"LG";line-height:1;text-transform:none}
.slot{position:absolute;left:40px;top:396px;width:880px;height:495px;overflow:hidden;background:#1e1f21}
.cap{position:absolute;left:40px;top:895px;width:880px;height:36px;font:400 26px/36px "OldStd";white-space:nowrap}'''
def scene(id,css,body,js,vars):
    v=json.dumps([{"id":k,"type":"string","label":l,"default":d} for k,l,d in vars],ensure_ascii=False).replace("'","&#39;")
    open(f'compositions/{id}.html','w').write(f"""<!doctype html>
<html data-composition-variables='{v}'>
<body>
<template>
<style>
{FONT}
#root{{position:absolute;inset:0;overflow:hidden}}
{css}
</style>
<div id="root" data-composition-id="{id}" data-width="1920" data-height="1080">
{body}
</div>
<script>
(function(){{
const tl = gsap.timeline({{ paused: true }});
{js}
window.__timelines["{id}"] = tl;
}})();
</script>
</template>
</body>
</html>
""")
# ---------------------------------------------------------------- editions
eds=[('1995','40 CVs MAILED. NO COPIES KEPT.','#1e1a16',157),('1999','JOB SITE STILL LOADING','#1e1a17',204),('2014','UPLOAD CV. TYPE IT AGAIN.','#1d1b1a',188),('2023','WHICH VERSION DID I SEND?','#1d1c1f',182),('2027','CV DRAFTED FROM CONFIRMED EXPERIENCE','#201d27',119)]
body='<div id="ed-desk"></div>\n'
for y,h,c,s in eds:
    photo='' if y!='2027' else '<div class="slot" id="ed-slot" data-layout-ignore><img id="ed-live" src="assets/img/uiB.png" alt=""><img id="ed-dots" src="assets/img/uiB-halftone.png" alt=""></div><div class="cap" style="color:#201d27">Above: the app at work.</div>'
    body+=f'<div class="spin" id="ed-s{y}"><div class="page" id="ed-p{y}"><img class="sheet" src="assets/img/page{y}.jpg" alt=""><div class="hl" id="ed-h{y}" style="color:{c};font-size:{s}px" data-var-text="h{y}">{h}</div>{photo}</div></div>\n'
css=PAGE+'''
#ed-desk{position:absolute;inset:0;background:radial-gradient(ellipse 75% 80% at 50% 42%,#4a4038 0%,#26201c 62%,#15110f 100%)}
#ed-slot img{position:absolute;left:0;top:0;width:880px;height:495px;display:block}'''
js='''const SC=1.12, X=(1920-1500*SC)/2, Y=16;
tl.set(".page",{x:X,y:Y,scale:SC},0);
// the 1995 page is readable on frame 0 and settles onto the desk
tl.fromTo("#ed-s1995",{scale:1.05,rotation:-1.6},{scale:1,rotation:-.7,duration:2.4,ease:"power3.out"},0);
// beat-grid: every second beat (2.63, 3.68, 4.73), then the big one at 5.79
const spin=(id,at,rot,dx,dy,turns,d)=>{
  tl.set(id,{opacity:0},0);
  tl.set(id,{opacity:1},at-d);
  tl.fromTo(id,{scale:.03,rotation:rot-360*turns,x:dx*.2,y:dy*.2},{scale:1,rotation:rot,x:dx,y:dy,duration:d+.08,ease:"power2.out"},at-d);
};
spin("#ed-s1999",2.63,1.9,26,8,2,.46);
spin("#ed-s2014",3.68,-2.1,-22,4,2,.46);
spin("#ed-s2023",4.73,1.4,14,10,2,.46);
spin("#ed-s2027",5.79,0,0,0,3,.62); // beat-locked: 5.79s
// a covered headline is switched off once the next sheet hides it
[['1995',2.72],['1999',3.77],['2014',4.82],['2023',5.88]].forEach(([y,t])=>tl.set('#ed-h'+y,{opacity:0},t));
// every landing shoves the pile
[[2.63,["#ed-s1995"]],[3.68,["#ed-s1999","#ed-s1995"]],[4.73,["#ed-s2014","#ed-s1999","#ed-s1995"]]].forEach(([t,a],k)=>a.forEach((s,i)=>tl.to(s,{y:"+="+(7-i*2),rotation:"+="+((k%2?1:-1)*(.9-i*.25)),duration:.3,ease:"power3.out"},t)));
// the photograph comes alive, then we walk into it
tl.fromTo("#ed-dots",{opacity:1},{opacity:0,duration:.42,ease:"power1.inOut"},7.37); // beat-locked: 7.37s (track 8.44)
const P=1920/880;
const G=SC*1.022;tl.to("#ed-p2027",{scale:G,x:(1920-1500*G)/2,y:16-12,duration:1.93,ease:"none"},5.87);
tl.to("#ed-p2027",{scale:P,x:-40*P,y:-396*P,duration:.78,ease:"power3.inOut"},7.8);'''
scene('editions',css,body,js,[('h'+y,'Headline '+y,h) for y,h,_,_ in eds])
# ---------------------------------------------------------------- inside
UI='''.shot{position:absolute;left:0;top:0;width:1600px;height:900px;display:block}
.doc{position:absolute;left:0;top:0;width:860px;height:1015px;transform-origin:0 0;box-shadow:0 2px 8px rgba(0,0,0,.35),0 34px 90px rgba(0,0,0,.6)}'''
css=UI+'''
#in-bg{position:absolute;inset:0;background:#1e1f21}
#in-cam{position:absolute;left:0;top:0;width:1600px;height:900px;transform-origin:0 0}
.lab{position:absolute;left:96px;background:#f4f1ea;color:#1e1a16;font-family:"OldStd";font-weight:700;padding:20px 30px 22px;box-shadow:0 20px 60px rgba(0,0,0,.5)}
#in-c1{top:780px;width:800px;font-size:46px;line-height:1.14}
#in-c2{top:850px;font-size:56px;line-height:1.1;white-space:nowrap}
#in-cur{position:absolute;left:0;top:0;width:46px;height:46px}
#in-press{position:absolute;left:1159px;top:833px;width:242px;height:42px;border-radius:8px;background:#fff}'''
body='''<div id="in-bg"></div>
<div id="in-cam" data-layout-allow-overflow><img class="shot" id="in-b" src="assets/img/uiB.png" alt=""><img class="shot" id="in-1" src="assets/img/uiC1.png" alt=""><img class="shot" id="in-2" src="assets/img/uiC2.png" alt=""><div id="in-press"></div></div>
<div id="in-cam2w" style="position:absolute;inset:0"><img class="shot" id="in-d" src="assets/img/uiD.png" alt="" style="transform-origin:0 0"></div>
<img class="doc" id="in-letter" data-layout-allow-overflow src="assets/img/cl.png" alt="">
<div class="lab" id="in-c1" data-layout-allow-overflow data-var-text="caption1">Each requirement, checked against experience you confirm.</div>
<div class="lab" id="in-c2" data-layout-allow-overflow data-var-text="caption2">Drafting sends nothing.</div>
<svg id="in-cur" viewBox="0 0 24 24" data-layout-ignore><path d="M4 2l15 11.5-6.7.9 3.9 7-2.9 1.5-3.8-7L4 20.5z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>'''
js='''const T0=8.6, at=t=>t-T0;           // storyboard times are film time
const S=2.05, TX=-655*S, TY=1066-884*S, px=x=>TX+x*S, py=y=>TY+y*S;
tl.fromTo("#in-cam",{scale:1.2,x:0,y:0},{scale:S,x:TX,y:TY,duration:.72,ease:"power3.inOut"},0);
tl.set(["#in-1","#in-2","#in-press"],{opacity:0},0);
tl.set("#in-cam2w",{opacity:0},0);
// two confirmations, both on strong cues
tl.to("#in-1",{opacity:1,duration:.08},at(9.5));   // beat-locked: 9.47s (track 10.54)
tl.to("#in-2",{opacity:1,duration:.08},at(10.56));  // beat-locked: 10.53s (track 11.60)
tl.fromTo("#in-press",{opacity:0},{opacity:.35,duration:.07,yoyo:true,repeat:1,immediateRender:false},at(11.05));
// pointer
tl.fromTo("#in-cur",{x:1500,y:1120,opacity:1},{x:px(1310),y:py(512),duration:.62,ease:"power2.inOut"},at(8.78));
tl.to("#in-cur",{x:px(1320),y:py(677),duration:.5,ease:"power2.inOut"},at(9.9));
tl.to("#in-cur",{x:px(1300),y:py(855),duration:.4,ease:"power2.inOut"},at(10.62));
[9.43,10.49,11.02].forEach(t=>{tl.to("#in-cur",{scale:.84,duration:.05,ease:"power1.in"},at(t));tl.to("#in-cur",{scale:1,duration:.14,ease:"power2.out"},at(t)+.06)});
tl.to("#in-cur",{opacity:0,duration:.15},at(11.3));
// captions are newspaper cuttings laid on the glass
tl.fromTo("#in-c1",{x:-1040,rotation:-7},{x:0,rotation:-1.5,duration:.5,ease:"power4.out"},at(8.98));
tl.to("#in-c1",{x:-1040,rotation:-5,duration:.3,ease:"power3.in"},at(11.24));
// Prepare application: the document view takes over
const D=1.75, dx=960-1137*D, dy=1092-884*D;
tl.to("#in-cam",{scale:S*1.12,x:TX-(1280*S*.12),y:TY-(855*S*.12),duration:.34,ease:"power2.in"},at(11.24));
tl.set("#in-cam2w",{opacity:1},at(11.56));tl.set("#in-cam",{opacity:0},at(11.56));
tl.fromTo("#in-d",{scale:D*.9,x:960-1137*D*.9,y:dy+110},{scale:D*.985,x:960-1137*D*.985,y:dy+14,duration:.5,ease:"expo.out",immediateRender:false},at(11.56));
tl.to("#in-d",{scale:D,x:dx,y:dy,duration:14.17-12.06,ease:"none"},at(12.06)); // beat-locked: 11.58s (track 12.65)
tl.fromTo("#in-c2",{x:-860,rotation:5},{x:0,rotation:1.2,duration:.5,ease:"power4.out"},at(12.1));
// beat-grid: letter at 12.63s
tl.fromTo("#in-letter",{x:1180,y:1180,rotation:11},{x:990,y:196,rotation:3.2,duration:.62,ease:"power4.out"},at(12.5));
tl.to("#in-c2",{x:-900,rotation:3,duration:.3,ease:"power3.in"},at(13.86));'''
scene('inside',css,body,js,[('caption1','Caption 1','Each requirement, checked against experience you confirm.'),('caption2','Caption 2','Drafting sends nothing.')])
# ---------------------------------------------------------------- tomorrow
css=PAGE+UI+'''
#to-bg{position:absolute;inset:0;background:#0f1012}
#to-glow{position:absolute;left:160px;top:60px;width:1600px;height:960px;border-radius:50%;background:radial-gradient(closest-side,rgba(201,148,243,.62),rgba(201,148,243,0))}
#to-persp{position:absolute;inset:0;perspective:2600px}
#to-flip{position:absolute;inset:0;transform-style:preserve-3d}
#to-front,#to-back{position:absolute;inset:0;backface-visibility:hidden}
#to-page{box-shadow:0 0 0 1.5px rgba(217,182,246,.55),0 0 70px rgba(201,148,243,.28)}
#to-head{color:#ecd9fb;text-shadow:0 0 26px rgba(201,148,243,.45)}
#to-stage{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0}
#to-ad{position:absolute;left:0;top:0;width:1500px;height:1000px;transform-origin:0 0;background:#c994f3;color:#1b1222;font-family:"InterA";text-align:center}
#to-ad .r1{position:absolute;inset:100px 92px 104px;border:6px solid #1b1222}#to-ad .r2{position:absolute;inset:113px 105px 117px;border:2px solid #1b1222}
#to-ad .k{position:absolute;left:0;right:0;top:134px;font:400 30px/1 "OldStd"}
#to-ad img{position:absolute;left:400px;top:182px;width:700px;height:187px}
#to-ad .t{position:absolute;left:0;right:0;font:400 92px/1 "LG";letter-spacing:.005em}
#to-ad .n{position:absolute;left:0;right:0;top:704px;font-weight:500;font-size:27px;letter-spacing:-.01em}
#to-url{position:absolute;left:420px;width:660px;top:762px;height:74px;line-height:74px;background:#1b1222;color:#f6ecfd;font-weight:600;font-size:32px;letter-spacing:-.01em}'''
body='''<div id="to-bg"></div><div id="to-glow" data-layout-ignore></div>
<div id="to-persp"><div id="to-flip">
<div id="to-front"><div class="page" id="to-page"><img class="sheet" src="assets/img/page2095.jpg" alt=""><div class="hl" id="to-head" style="font-size:139px" data-var-text="h2095">ROBOT STILL WANTS A COVER LETTER</div>
<div class="slot" data-layout-ignore><div id="to-stage"><img class="shot" id="to-d" src="assets/img/uiD.png" alt=""><img class="doc" id="to-letter" src="assets/img/cl.png" alt=""></div></div>
<div class="cap" id="to-cap" style="color:#ecd9fb;font-size:31px" data-var-text="caption2095">The letter in question. Exact copy on file since 2027.</div></div></div>
<div id="to-back"><div id="to-ad"><div class="r1"></div><div class="r2"></div><div class="k">Advertisement</div><img src="assets/img/agency-ad.svg" alt="Agency wordmark"><div class="t" style="top:398px">COMPARE JOBS.</div><div class="t" style="top:494px">DRAFT FROM CONFIRMED EXPERIENCE.</div><div class="t" style="top:590px">KEEP A COPY OF EXACTLY WHAT YOU SENT.</div><div class="n" data-var-text="adline">Employment Agency. Open source, for job seekers. Runs on your own computer.</div><div id="to-url" data-var-text="url">employment-agency-demo.vercel.app</div></div></div>
</div></div>'''
pts=[]
for f in range(int(14.2*30),678,4): pts.append([round(f/30-14.2,3),round(.34+.5*sum(x['rms'] for x in ad[f:f+4])/max(1,len(ad[f:f+4])),3)])
js='''const T0=14.2, at=t=>t-T0;
const P=1920/880, SC=1.12, X=(1920-1500*SC)/2, Y=16, D=1.75;
tl.set("#to-stage",{scale:1/P},0);
tl.set("#to-d",{transformOrigin:"0 0",scale:D,x:960-1137*D,y:1092-884*D},0);
tl.set("#to-letter",{x:990,y:196,rotation:3.2},0);
// out of the same photograph, sixty-eight years later. Lands as the track comes back: beat-locked 15.27s (track 16.34)
tl.fromTo("#to-page",{scale:P,x:-40*P,y:-396*P},{scale:SC,x:X,y:Y,duration:1.07,ease:"power3.inOut"},0);
tl.fromTo("#to-flip",{rotationY:0,rotationX:0,scale:1},{rotationY:-4,rotationX:1.6,scale:.965,duration:1.3,ease:"power2.inOut"},.25);
tl.to("#to-flip",{rotationY:4,rotationX:-.6,duration:3.0,ease:"sine.inOut"},1.62);
// the back page
tl.set("#to-back",{rotationY:180},0);
tl.set("#to-back",{opacity:0},0);tl.set("#to-back",{opacity:1},at(19.1));tl.set("#to-front",{opacity:0},at(19.2));
tl.set("#to-ad",{x:X,y:Y-20,scale:SC},0);
tl.to("#to-flip",{rotationY:180,rotationX:0,scale:1,duration:.72,ease:"power3.inOut"},at(18.78)); // beat-locked: lands 19.47s (track 20.53)
tl.to("#to-ad",{scale:1.3,x:960-750*1.3,y:540-500*1.3,duration:.72,ease:"power3.inOut"},at(18.9));
tl.to("#to-ad",{scale:1.335,x:960-750*1.335,y:540-500*1.335,duration:2.98,ease:"none"},at(19.62));
// audio-reactive: music level drives the light behind the page
const LEVEL=%s;
tl.set("#to-glow",{opacity:0,scale:.8},0);
LEVEL.forEach(([t,v])=>{const k=Math.min(1,t/1.1);tl.to("#to-glow",{opacity:v*k,scale:.9+v*.22,duration:.13,ease:"none"},t)});'''%json.dumps(pts)
scene('tomorrow',css,body,js,[('h2095','Headline 2095','ROBOT STILL WANTS A COVER LETTER'),('caption2095','Photo caption','The letter in question. Exact copy on file since 2027.'),('adline','Ad line','Employment Agency. Open source, for job seekers. Runs on your own computer.'),('url','URL','employment-agency-demo.vercel.app')])
# ---------------------------------------------------------------- root
sfx=[('card-place-3',0.0,.4),
('card-slide-3',2.2,.55),('impactSoft_medium_001',2.62,.7),('card-slide-5',3.25,.55),('impactSoft_medium_002',3.67,.7),('card-slide-3',4.3,.55),('impactSoft_medium_004',4.72,.7),('card-fan-1',5.2,.5),('impactSoft_heavy_003',5.77,.6),
('card-shove-1',7.95,.45),('card-slide-5',8.98,.45),('click_003',9.48,.8),('drop_001',9.53,.5),('click_003',10.54,.8),('drop_002',10.59,.5),('click_002',11.07,.8),('card-shove-2',11.5,.5),('card-slide-3',12.48,.55),('card-place-2',12.9,.45),
('card-shove-1',14.3,.4),('impactSoft_heavy_003',15.25,.45),('card-fan-1',18.85,.5),('impactSoft_medium_001',19.46,.65),('impactBell_heavy_003',19.48,.3)]
import subprocess
au='';lanes=[-1]*6
for i,(f,t,v) in enumerate(sfx):
    d=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f'assets/sfx/{f}.ogg']));l=next(k for k in range(6) if lanes[k]<=t);lanes[l]=t+d
    au+=f'<audio id="sfx-{i+1}" class="clip" data-start="{t}" data-duration="{round(d,3)}" data-track-index="{11+l}" data-volume="{v}" src="assets/sfx/{f}.ogg"></audio>\n'
host=lambda i,s,d:f'<div id="{i}" class="clip" data-composition-id="{i}" data-composition-src="compositions/{i}.html" data-start="{s}" data-duration="{d}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>\n'
open('index.html','w').write(f'''<!doctype html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=1920, height=1080"><title>The Evening Applicant</title>
<script src="assets/gsap.min.js"></script>
<style>*{{margin:0;padding:0;box-sizing:border-box}}html,body{{width:1920px;height:1080px;overflow:hidden;background:#15110f}}</style></head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="22.6" data-width="1920" data-height="1080" MB>
{host('editions',0,8.6)}{host('inside',8.6,5.6)}{host('tomorrow',14.2,8.4)}<audio id="music" class="clip" data-start="0" data-duration="22.6" data-media-start="1.07" data-track-index="10" data-volume="0.45" data-fade-out="1.6" src="assets/music/vol-9.mp3"></audio>
{au}</div>
<script>window.__timelines=window.__timelines||{{}};window.__timelines["main"]=gsap.timeline({{paused:true}});</script>
</body></html>
'''.replace(' MB>','>'))
