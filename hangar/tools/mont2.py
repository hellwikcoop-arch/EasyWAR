# python3 tools/mont2.py dirA dirB ids out labelA labelB  — порівняльний аркуш (ліворуч A, праворуч B)
import sys
from PIL import Image,ImageDraw
a,b,ids,out=sys.argv[1],sys.argv[2],sys.argv[3].split(','),sys.argv[4];la,lb=(sys.argv[5:7]+['BEFORE','AFTER'])[:2]
W=560
def cell(f,lab):
  im=Image.open(f).convert('RGB');w,h=im.size;im=im.crop((0,int(h*.12),int(w*.86),int(h*.9)));im=im.resize((W,int(W*im.size[1]/im.size[0])));d=ImageDraw.Draw(im);d.rectangle((0,0,len(lab)*7+10,16),fill=(0,0,0));d.text((5,3),lab,fill=(255,230,0));return im
ch=cell(f'{a}/{ids[0]}_s.png','x').size[1];s=Image.new('RGB',(W*2+6,ch*len(ids)+3*len(ids)),(20,20,20))
for i,d in enumerate(ids):s.paste(cell(f'{a}/{d}_s.png',d+' '+la),(0,i*(ch+3)));s.paste(cell(f'{b}/{d}_s.png',d+' '+lb),(W+6,i*(ch+3)))
s.save(out,quality=84)
