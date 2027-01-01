import sys,glob,os,numpy as np;from PIL import Image;from multiprocessing import Pool
d=sys.argv[1]
def go(q):
    fs=sorted(glob.glob(f'{d}/{q}_*.jpg'));a=sum(np.asarray(Image.open(f).convert('RGB')).astype('f4') for f in fs)/len(fs)
    Image.fromarray((a+.5).astype('u1')).save(f'{d}/{q}.png',compress_level=1);[os.remove(f) for f in fs]
if __name__=='__main__':
    with Pool(4) as p:p.map(go,sorted({os.path.basename(f)[:4] for f in glob.glob(d+'/*_*.jpg')}))
