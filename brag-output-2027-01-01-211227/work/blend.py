import os,glob,numpy as np;from PIL import Image;from multiprocessing import Pool
main=sorted(glob.glob('f30/*.png'));os.makedirs('out',exist_ok=True);blur={}
for d in os.listdir('f240'):
    fs=sorted(glob.glob(f'f240/{d}/*.png'));a=int(d)
    for k in range(len(fs)//8):blur[a+k]=fs[k*8:k*8+5]
def go(i):
    fs=blur.get(i,[main[i]]);a=sum(np.asarray(Image.open(f).convert('RGB')).astype('f4') for f in fs)/len(fs)
    Image.fromarray((a+.5).astype('u1')).save(f'out/{i:04d}.png',compress_level=1)
    return 0
if __name__=='__main__':
    print(len(main),len(blur))
    with Pool(4) as p:p.map(go,range(len(main)))
