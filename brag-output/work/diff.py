import sys,numpy as np,glob;from PIL import Image;from multiprocessing import Pool
import subprocess
src=sys.argv[1]
p=subprocess.run(['ffmpeg','-v','error','-i',src]+(['-vf','scale=480:270'])+['-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True) if src.endswith('mp4') else subprocess.run(['ffmpeg','-v','error','-i',src+'/%04d.png','-vf','scale=480:270','-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True)
a=np.frombuffer(p.stdout,'u1').reshape(-1,270,480,3).astype('f4');d=np.abs(np.diff(a,axis=0)).mean((1,2,3));np.save('d.npy',d)
print('frames',len(a),'median',np.median(d))
for i in range(len(d)):
    nb=np.r_[d[max(0,i-4):i],d[i+1:i+5]];m=np.median(nb)
    if d[i]>6 and d[i]>2.2*m+1:print('spike',i+1,round(d[i],1),'nb',round(m,1))
z=[i+1 for i in range(len(d)) if d[i]<.02];run=[]
for i in z:
    if run and i==run[-1][1]+1:run[-1][1]=i
    else:run.append([i,i])
print('still runs',run);l=a.mean((1,2,3));print('reversals',[i for i in range(1,len(l)-1) if (l[i]-l[i-1])*(l[i+1]-l[i])<0 and min(abs(l[i]-l[i-1]),abs(l[i+1]-l[i]))>3])
