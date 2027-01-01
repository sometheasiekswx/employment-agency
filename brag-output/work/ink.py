import numpy as np,glob,re
from PIL import Image,ImageFilter
from scipy.ndimage import gaussian_filter as G
rng=np.random.default_rng(3)
def proc(src,dst,paper,ink,rough,q=92,show=.05,scale=1):
    a=np.asarray(Image.open(src).convert('L')).astype('f4')/255
    h,w=a.shape
    n=G(rng.standard_normal((h,w)).astype('f4'),1.1*scale);n/=n.std()
    fib=G(rng.standard_normal((h//2+1,w//2+1)).astype('f4'),(1,5));fib/=fib.std();fib=np.kron(fib,np.ones((2,2),'f4'))[:h,:w]
    low=G(rng.standard_normal((h//16+1,w//16+1)).astype('f4'),9);low/=low.std();low=np.asarray(Image.fromarray(low).resize((w,h),3))
    i=1-G(a,.75*scale); i=np.clip((i-.35+n*.09*rough)*4.2+.5,0,1)        # ink spread, broken edges
    i*=np.clip(.93+n*.05*rough+low*.02,0,1)
    back=G((1-a)[:,::-1],3.5*scale)*show
    p=np.array(paper,'f4')/255;k=np.array(ink,'f4')/255
    pap=p[None,None]*(1+fib[...,None]*.012*rough+low[...,None]*.014*rough+n[...,None]*.008*rough)
    pap=pap*(1-back[...,None])
    o=pap*(1-i[...,None])+k*i[...,None]
    Image.fromarray((np.clip(o,0,1)*255).astype('u1')).save(dst,quality=q)
proc('tex/_ink95.png','tex/p1995.jpg',(229,218,193),(30,27,24),1,93,.06,2.2)
def mix(a,b,t):return tuple(x+(y-x)*t for x,y in zip(a,b))
for f in sorted(glob.glob('tex/_ink[12]*.png')):
    y=int(re.search(r'(\d{4})',f).group(1))
    if y<2027:
        t=(y-1995)/32;proc(f,f'tex/p{y}.jpg',mix((229,218,193),(247,246,250),t),mix((30,27,24),(37,34,45),t),1-t*.8,90,.05*(1-t))
    else:  # future pages: luminous ink on glass, transparent ground
        a=np.asarray(Image.open(f).convert('L')).astype('f4')/255;i=1-a
        g=np.clip(i+G(i,7)*.55,0,1);c=np.array((216,178,250),'f4')
        al=np.clip(g*.95+.055,0,1)
        o=np.zeros(a.shape+(4,),'u1');o[...,:3]=c;o[...,3]=(al*255)
        e=6;o[:e,:,3]=o[-e:,:,3]=170;o[:,:e,3]=o[:,-e:,3]=170
        Image.fromarray(o).save(f'tex/p{y}.png')
proc('tex/_inkO.png','tex/outro95.jpg',(229,218,193),(30,27,24),1,93,.0,1.6)
