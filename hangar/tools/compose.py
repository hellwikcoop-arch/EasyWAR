import sys
from PIL import Image
d,ids,views,out=sys.argv[1],sys.argv[2].split(','),sys.argv[3].split(','),sys.argv[4];sc=float(sys.argv[5]) if len(sys.argv)>5 else .5
ims=[[Image.open(f'{d}/{i}_{v}.png').convert('RGB') for v in views] for i in ids]
w,h=ims[0][0].size;W,H=int(w*sc),int(h*sc)
o=Image.new('RGB',(W*len(views),H*len(ids)))
for r,row in enumerate(ims):
  for c,im in enumerate(row):o.paste(im.resize((W,H)),(c*W,r*H))
o.save(out,quality=84)
