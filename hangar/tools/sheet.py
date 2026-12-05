import sys
from PIL import Image
ids=sys.argv[2].split(',');d=sys.argv[1];out=sys.argv[3]
rows=[]
for i in ids:
  ims=[Image.open(f'{d}/{i}_{v}.png').convert('RGB') for v in 'abs']
  ims=[im.resize((int(im.width*float(sys.argv[4] if len(sys.argv)>4 else .4)),int(im.height*float(sys.argv[4] if len(sys.argv)>4 else .4)))) for im in ims];rows.append(ims)
w,h=rows[0][0].size;s=Image.new('RGB',(w*3,h*len(rows)))
for r,ims in enumerate(rows):
  for c,im in enumerate(ims):s.paste(im,(c*w,r*h))
s.save(out,quality=85)
