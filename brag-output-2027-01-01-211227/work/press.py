import numpy as np;from PIL import Image,ImageOps;from scipy.ndimage import gaussian_filter as G
import os;A='../composition/assets/img/';os.makedirs(A,exist_ok=True);rng=np.random.default_rng(4)
SC=2;X,Y,W,H=[v*SC for v in(40,396,880,495)]
def screen(g,p=8.5):  # 45 degree dot screen; g is ink 0..1
    h,w=g.shape;y,x=np.mgrid[0:h,0:w];a=np.pi/4;u=(x*np.cos(a)+y*np.sin(a))*2*np.pi/p;v=(-x*np.sin(a)+y*np.cos(a))*2*np.pi/p
    t=(np.cos(u)*np.cos(v)+1)/2;r=np.argsort(np.argsort(t[:400,:400].ravel()));srt=np.sort(t[:400,:400].ravel());t=np.searchsorted(srt,t)/srt.size
    return np.clip((g-(1-t))*5+.5,0,1)
def L(f):return 1-np.asarray(Image.open(f).convert('L')).astype('f4')/255
def press(y,paper,ink,rough,photo=True):
    i=L(f'ink{y}.png')
    if photo:
        g=L(f'art{y}.png');g=np.asarray(Image.fromarray(g).resize((W,H),3));i[Y:Y+H,X:X+W]=screen(np.clip(g*.94+.04,0,1))
    h,w=i.shape;n=G(rng.standard_normal((h,w)).astype('f4'),1.0);n/=n.std();fib=G(rng.standard_normal((h,w)).astype('f4'),(1.2,7));fib/=fib.std()
    lo=G(rng.standard_normal((h//16,w//16)).astype('f4'),8);lo/=lo.std();lo=np.asarray(Image.fromarray(lo).resize((w,h),3))
    i=np.clip((G(i,.6)-.38+n*.08*rough)*3.6+.5,0,1)*np.clip(.94+n*.04*rough,0,1)
    p=np.array(paper)/255;k=np.array(ink)/255;o=p*(1+(fib*.012+lo*.016+n*.006)[...,None]*rough)
    yy,xx=np.mgrid[0:h,0:w];o*= (1-.10*rough*np.clip(1-np.minimum(np.minimum(xx,w-xx),np.minimum(yy,h-yy))/90,0,1)**2)[...,None]  # worn edges
    o=o*(1-i[...,None])+k*i[...,None];Image.fromarray((np.clip(o,0,1)*255).astype('u1')).save(f'{A}page{y}.jpg',quality=93)
press(1995,(226,212,182),(32,27,22),1);press(1999,(232,222,198),(31,27,24),.85);press(2014,(239,235,224),(30,28,27),.6);press(2023,(244,243,240),(30,29,31),.4);press(2027,(247,246,250),(33,30,40),.25,False)
i=L('ink2095.png');g=np.clip(i+G(i,5)*.5,0,1);b=np.array((24,25,28),'f4');c=np.array((226,200,250),'f4');Image.fromarray((b+(c-b)*g[...,None]).astype('u1')).save(A+'page2095.jpg',quality=94)
# UI: the real app, dark theme; 2027 lead photo also as a halftone
U='../../brag-output/work/ui/'
for n,o in(('B-dark','uiB'),('C1-dark','uiC1'),('C2-dark','uiC2'),('D-dark','uiD')):Image.open(U+n+'.png').convert('RGB').resize((3200,1800),3).save(A+o+'.png')
g=1-np.asarray(Image.open(U+'B-dark.png').convert('L').resize((1760,990),3)).astype('f4')/255
s=screen(np.clip((g-.08)*.98,0,1),6.5);pp=np.array((247,246,250),'f4');k=np.array((33,30,40),'f4');Image.fromarray((pp+(k-pp)*s[...,None]).astype('u1')).save(A+'uiB-halftone.png')
for n in('cv','cl'):
    m=Image.open(U+n+'-1.png').convert('RGB');m.crop((0,0,m.width,int(m.width*1.18))).resize((1500,1770),3).save(A+n+'.png')
