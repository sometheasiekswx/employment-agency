import numpy as np,soundfile as sf
from scipy.signal import butter,sosfilt,fftconvolve
SR=48000;BT=14/30;TOT=50*BT;N=int(TOT*SR)+1;rng=np.random.default_rng(5)
T=lambda b:int(round(b*BT*SR))
hz=lambda m:440*2**((m-69)/12)
def flt(x,lo=None,hi=None,o=2):
    if lo:x=sosfilt(butter(o,lo,'hp',fs=SR,output='sos'),x,axis=0)
    if hi:x=sosfilt(butter(o,hi,'lp',fs=SR,output='sos'),x,axis=0)
    return x
def add(bus,x,b,g=1,pan=0):
    i=T(b);x=np.asarray(x)
    if x.ndim==1:x=np.stack([x*np.cos((pan+1)*np.pi/4),x*np.sin((pan+1)*np.pi/4)],1)*1.414
    n=min(len(x),N-i)
    if n>0:bus[i:i+n]+=x[:n]*g
def env(n,a,r):  # attack sec, exp release tau
    t=np.arange(n)/SR;return np.minimum(t/a,1)*np.exp(-np.maximum(t-a,0)/r)
def fade(x,s=.01):
    k=int(s*SR);x=x.copy();x[-k:]*=np.linspace(1,0,k)[(...,)+(None,)*(x.ndim-1)];return x
def piano(m,d=1.2,v=1):
    n=int(d*SR);t=np.arange(n)/SR;f=hz(m);x=0
    for k in range(1,11):
        fk=f*k*np.sqrt(1+.0004*k*k)
        if fk<9000:x=x+np.sin(2*np.pi*fk*t+k)*np.exp(-t*(1.6+.9*k))/k**1.25
    return fade(x*np.minimum(t/.003,1)*v*.5,.05)
def pluck(m,d=.5,cut=3200,v=1):
    n=int(d*SR);t=np.arange(n)/SR;f=hz(m);x=0
    for det in(-.06,.05):
        ff=f*2**(det/12)
        for k in range(1,26):
            if ff*k<14000:x=x+np.sin(2*np.pi*ff*k*t+k*det*9)/k*np.exp(-t*(3+k*ff/cut*9))
    return fade(x*np.minimum(t/.002,1)*v*.35,.02)
def glass(m,d=2.6,v=1):
    n=int(d*SR);t=np.arange(n)/SR;f=hz(m);x=0
    for r,a,dc in((1,1,1.4),(2.0,.32,2.2),(3.01,.16,3.5),(5.4,.05,7)):x=x+a*np.sin(2*np.pi*f*r*t)*np.exp(-t*dc)
    return fade(x*np.minimum(t/.008,1)*v*.4,.1)
def pad(ms,d,cut=1800,v=1,a=.5,r=.6):
    n=int(d*SR);t=np.arange(n)/SR;o=np.zeros((n,2))
    for m in ms:
        for c in(0,1):
            for det in(-.11,0,.09):
                f=hz(m+det*(1.3 if c else 1));ph=rng.random()*6
                for k in range(1,14):
                    if f*k<8000:o[:,c]+=np.sin(2*np.pi*f*k*t+ph*k)/k/(1+(f*k/cut)**2)
    e=np.minimum(t/a,1)*np.minimum((d-t)/r,1);return o*e[:,None]*v*.06
def kick(v=1,f0=150,f1=47,d=.34):
    n=int(d*SR);t=np.arange(n)/SR;f=f1+(f0-f1)*np.exp(-t*34);x=np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t*9);return fade(np.tanh(x*1.5)*v*np.minimum(t/.001,1),.03)
def noise(d):return rng.standard_normal(int(d*SR))
def snare(v=1):
    n=int(.2*SR);t=np.arange(n)/SR;return fade((flt(noise(.2),900,7500)*np.exp(-t*24)*.5+np.sin(2*np.pi*190*t)*np.exp(-t*30)*.5)*v)
def clap(v=1):
    n=int(.24*SR);t=np.arange(n)/SR;e=sum(np.exp(-np.maximum(t-s,0)*(110 if s<.02 else 20))*(t>=s) for s in(0,.009,.021));return fade(flt(noise(.24),900,6500)*e*.3*v)
def hat(v=1,d=.05,lo=7000):
    n=int(d*3*SR);t=np.arange(n)/SR;return fade(flt(noise(d*3),lo,13000)*np.exp(-t/d*2)*.28*v)
def sweep(d,f0,f1,v=1,shape='up',q=.55):   # filtered noise gliss by overlapping bands
    n=int(d*SR);t=np.arange(n)/n;x=noise(d);o=np.zeros(n);B=9;fs=np.geomspace(min(f0,f1),max(f0,f1),B);pos=np.log(f0*(f1/f0)**t)
    for f in fs:o+=flt(x,f*.72,f*1.4)*np.exp(-((pos-np.log(f))/q)**2)
    e={'up':t**2*np.minimum((1-t)/.04,1),'down':(1-t)**1.6*np.minimum(t/.03,1),'bell':np.sin(np.pi*t)**1.5}[shape];return o*e*v
ir=np.stack([noise(2.6)*np.exp(-np.arange(int(2.6*SR))/SR*2.6) for _ in(0,1)],1);ir=flt(ir,250,6500);ir/=np.sqrt((ir**2).sum(0))
irs=np.stack([noise(.5)*np.exp(-np.arange(int(.5*SR))/SR*11) for _ in(0,1)],1);irs=flt(irs,300,6000);irs/=np.sqrt((irs**2).sum(0))
rev=lambda x,i:np.stack([fftconvolve(x[:,c],i[:,c])[:N] for c in(0,1)],1)
Z=lambda:np.zeros((N,2))
F9=[53,60,64,67,69];Am=[57,60,64,67,72];Dm=[50,57,60,65,69];Bb=[46,58,62,65,69];C=[48,58,60,65,67];CE=[52,60,64,67,70]
MOT=[(0,72),(.5,69),(1,72),(1.5,77),(2.5,76),(3,72),(3.5,67)];MOT2=[(0,72),(.5,69),(1,72),(1.5,77),(2.5,79),(3,81)]
# ---- 1995
old=Z()
for bar,ch in((0,F9),(4,Am)):
    for i,m in enumerate(ch):add(old,piano(m,1.9),bar+i*.012,.34);add(old,piano(m,.8),bar+2.5+i*.01,.2)
    for b,m in(MOT if bar==0 else MOT2):add(old,piano(m,1.1),bar+b,.5)
    for b in(0,1.25,2.5):add(old,kick(.8,120,55),bar+b,.75)
    for b in(1,3):add(old,snare(1),bar+b,.62)
    for k in range(8):add(old,hat(1 if k%2==0 else .6,.03,5000),bar+k*.5+(.07 if k%2 else 0),.5)
t=np.arange(N)/SR;w=(.0011*np.sin(2*np.pi*.8*t)+.00018*np.sin(2*np.pi*7*t))*SR
idx=np.arange(N)-w-60;old=np.stack([np.interp(idx,np.arange(N),old[:,c]) for c in(0,1)],1)
old=old.mean(1,keepdims=True)*.85+old*.15;old=flt(np.tanh(flt(old,170,4200)*1.7)*.62,150,5200)
cr=np.zeros(N);k=rng.integers(0,T(8.3),210);cr[k]=rng.standard_normal(210)*rng.random(210)**2;cr=flt(cr,900,7000)*.9+flt(noise(TOT+.1)[:N],500,6000)*.0035
g=np.ones(N);a,b_=T(8),T(8.5);g[a:b_]=np.linspace(1,0,b_-a);g[b_:]=0;old=(old+cr[:,None])*g[:,None]
# ---- travel
tr=Z()
def travel(b0,root,inst):
    add(tr,sweep(4*BT,300,7000,.55),b0);add(tr,sweep(1.1*BT,5200,320,.5,'down'),b0)
    add(tr,pad([root,root+7,root+12,root+14],4*BT,1100,1.2,a=1.4,r=.06),b0)
    b=b0+.5;st=.5;k=0;sc=[60,65,67,69,72,74,77,79,81,84,86,89,91,93]
    while b<b0+3.7:
        add(tr,inst(sc[min(k//2,13)]),b,.26*(.5+.5*(b-b0)/4),(-1)**k*.45);k+=1
        st=.5 if b<b0+1 else .25 if b<b0+2.5 else .125;b+=st
travel(8,46,lambda m:piano(m,.5));travel(28,48,lambda m:glass(m,.7))
# ---- 2027
dr=Z();mu=Z();ba=Z()
CH=[F9,Am,Dm,Bb]
for i,ch in enumerate(CH):
    b0=12+4*i
    for b in range(4):
        if b0+b<27.6:add(dr,kick(1),b0+b,.82)
        add(dr,hat(1,.09,6500),b0+b+.5,.55,.15)
        if b%2:add(dr,clap(1),b0+b,.9)
    for k in range(16):add(dr,hat(.55 if k%2 else .8,.018,8000),b0+k*.25,.34,-.3)
    for s in(0,.75,1.5,2.5,3.25):
        for m in ch[1:]:add(mu,pluck(m,.42,2000),b0+s,.17,(m%3-1)*.4)
    for b,m in(MOT if i%2==0 else MOT2):add(mu,pluck(m,.7,4200),b0+b,.36,.12)
    add(mu,pad(ch[1:],4*BT,1500,.9,a=.05,r=.15),b0)
    r=ch[0]-12 if ch[0]>48 else ch[0]
    for s,d in((0,.7),(.75,.5),(1.5,.9),(2.5,.6),(3.25,.6)):
        n=int(d*BT*SR);tt=np.arange(n)/SR;x=np.tanh((np.sin(2*np.pi*hz(r)*tt)+.35*np.sin(4*np.pi*hz(r)*tt))*1.3)*np.minimum(tt/.004,1);add(ba,fade(x,.02),b0+s,.36)
duck=np.ones(N)
for b in list(range(12,28))+[40,41,42,43,44,45,46,47]:
    i=T(b);n=int(.3*SR);q=.28+.72*np.linspace(0,1,n)**1.3;m=min(n,N-i);duck[i:i+m]=np.minimum(duck[i:i+m],q[:m])
# ---- 2095, half time
fu=Z();fd=Z()
for b0,ch in((32,Dm),(36,Bb)):
    add(fu,pad([ch[0]]+ch[1:]+[ch[2]+12],4*BT+.5,1700,1.5,a=.05 if b0==32 else .2,r=.5),b0)
    for b,m in(MOT if b0==32 else MOT2[:5]):add(fu,glass(m+12),b0+b,.34,np.sin(b*2)*.6);add(fu,glass(m),b0+b,.16)
    add(fd,kick(1,110,40,.6),b0,.95);add(fd,kick(.7,100,42,.5),b0+2.5,.6);add(fd,snare(.8),b0+2,.38)
    for k in range(8):add(fd,hat(.6,.015,9000),b0+k*.5,.22,.5*(-1)**k)
# ---- outro: each strip lands in its own era's sound, then together
for m in F9+[72]:add(mu,piano(m,2.4),40,.30)
for m in F9+[76]:add(mu,pluck(m,.9,3000),41,.26)
for m in [53,60,65,69,72,77,84]:add(fu,glass(m,3.5),42,.26,(m%5-2)*.3)
add(mu,pad([53,60,64,67,72],8*BT,1900,1.25,a=.03,r=1.8),42)
for b,m in MOT:add(mu,pluck(m,.7,4000),43+b*.999 if b else 43,.0)
for b,m in((44,72),(44.5,69),(45,72),(45.5,77),(46.5,76),(47,79),(48,77)):
    add(mu,piano(m,1.6),b,.24);add(mu,pluck(m,.8,3600),b,.17);add(fu,glass(m+12,2.5),b,.17)
for b in(40,41,42):add(dr,kick(1),b,.85)
for b in range(44,48):add(dr,kick(1),b,.7);add(dr,hat(1,.08,6500),b+.5,.42,.15)
for b in(45,47):add(dr,clap(1),b,.75)
for b0,d,r in((40,2,41),(42,2,41),(44,2,46),(46,2,48),(48,2,41)):
    n=int(d*BT*SR);tt=np.arange(n)/SR;add(ba,fade(np.tanh(np.sin(2*np.pi*hz(r)*tt)*1.2)*np.minimum(tt/.006,1)*np.exp(-tt*.9),.05),b0,.36)
# ---- effects, same key and room
fx=Z()
for b in(12,32):add(fx,kick(1,90,36,.9),b,.8);add(fx,sweep(1.6,3800,260,.34,'down'),b)
for b,inst in((12,pluck),(32,glass)):
    for m in(65,72,77,84):add(fx,inst(m,1.6),b,.2)
n=int(2*BT*SR);tt=np.arange(n)/SR;pen=flt(noise(2*BT+.01)[:n],1500,5200)*(.35+.65*np.abs(np.sin(2*np.pi*2.6*tt)))*np.sin(np.pi*tt/tt[-1])**.5
add(fx,pen,2,.10,.2)
n=int(1.5*BT*SR);tt=np.arange(n)/SR;add(fx,flt(noise(1.5*BT+.01)[:n],2500,8000)*np.sin(np.pi*tt/tt[-1])*(.4+.6*np.abs(np.sin(2*np.pi*3*tt))),35.5,.045,.4)
for k,m in enumerate((77,81,84,89)):add(fx,glass(m,1.4),35.5+k*.375,.07,.3)
def click(f=1900):n=int(.03*SR);tt=np.arange(n)/SR;return fade(np.sin(2*np.pi*f*tt)*np.exp(-tt*260)+flt(noise(.03),2000,8000)[:n]*np.exp(-tt*500)*.5,.004)
add(fx,click(1400),8,.3);add(fx,click(1760),8.12,.3)                      # scissors
for b in(14.5,18,20,22):add(fx,click(1397),b,.34,.25)
for b,m in((18,77),(20,81)):add(fx,glass(m,1.3),b,.26,.3);add(fx,glass(m+7,1.3),b+.125,.15,.3)
for b,v in((14.5,.16),(15.75,.12),(22.5,.26),(23.2,.22),(26.9,.14),(33.2,.16)):add(fx,sweep(.5,700,3400,v,'bell'),b,1,.2)
for b in(39.25,40.25,41.25):add(fx,sweep(.42,500,3000,.3,'up'),b,1)
add(fx,sweep(.45,2400,900,.2,'bell'),12,1)
mu*=duck[:,None];ba*=duck[:,None]
def cut(x,b,f=.03):
    g=np.ones(N);i=T(b);k=int(f*SR);g[i:i+k]=np.linspace(1,0,k);return g
for x in(mu,ba,dr):  # clear the floor at the second jump
    g=np.ones(N);a=T(27.9);z=T(28.4);g[a:z]=np.linspace(1,0,z-a);g[z:T(39.9)]=0;x*=g[:,None]
big=rev(fu*.9+tr*.45+fx*.5+mu*.16,ir);small=rev(mu*.5+dr*.18+fx*.3,irs)
mix=old*1.0+tr*.8+dr*.72+mu*.95+ba*.85+fu*.95+fd*.8+fx*.8+big*.42+small*.3
mix=flt(mix,28);mid=mix.mean(1,keepdims=True);lo=flt(mix,None,120);mix=mix-lo+lo.mean(1,keepdims=True)
# even the eras out a little, then a soft ceiling
def rms(b0,b1):return np.sqrt((mix[T(b0):T(b1)]**2).mean())
print({k:round(20*np.log10(rms(*k)),1) for k in((0,8),(8,12),(12,28),(28,32),(32,40),(40,48))})
tgt={(0,8):-17.5,(8,12):-19,(12,28):-15.5,(28,32):-18.5,(32,39.8):-16.5,(39.8,50):-15.8};ga=np.ones(N)
for (a,b),d in tgt.items():ga[T(a):T(b) if b<50 else N]=10**((d-20*np.log10(rms(a,min(b,48))))/20)
k=int(.02*SR);ga=np.convolve(np.pad(ga,k//2,'edge'),np.ones(k)/k,'same')[k//2:k//2+N];mix*=ga[:,None]
mix=np.tanh(mix*1.05)/1.05*.93
g=np.ones(N);k=int(1.1*SR);g[-k:]=np.linspace(1,0,k)**1.4;k=int(.01*SR);g[:k]*=np.linspace(0,1,k);mix*=g[:,None]
sf.write('score.wav',mix[:int(700/30*SR)],SR,subtype='PCM_24');print('peak',abs(mix).max())
