# python3 grid.py out.jpg cols scale img1 img2 ...  (labels = file stem)
import sys,os
from PIL import Image,ImageDraw,ImageFont
out,cols,sc=sys.argv[1],int(sys.argv[2]),float(sys.argv[3]);fs=sys.argv[4:]
ims=[Image.open(f).convert('RGB') for f in fs];ims=[i.resize((int(i.width*sc),int(i.height*sc))) for i in ims]
w=max(i.width for i in ims);h=max(i.height for i in ims);rows=(len(ims)+cols-1)//cols
S=Image.new('RGB',(w*cols,h*rows),(20,20,20));d=ImageDraw.Draw(S)
try:F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',14)
except:F=None
for k,(im,f) in enumerate(zip(ims,fs)):
  x,y=(k%cols)*w,(k//cols)*h;S.paste(im,(x,y));d.text((x+6,y+h-20),os.path.basename(f).rsplit('.',1)[0],fill=(255,230,0),font=F)
S.save(out,quality=85)
