// 두 상자의 네 축 모두에서 겹치는 시간 구간을 구한다. 시작부터 겹치면 최소 이동 축을 쓴다.
export const rotatedBoxes = `
dotc=abs(ca*cb+sa*sb); dots=abs(ca*sb-sa*cb);
enter=0; leave=1; axis=1;
while(axis<=4){
    if(axis<=2){
        if(axis==1){ux=ca;uy=0-sa;span=(width+dotc*otherw+dots*otherh)*0.5;}
        else{ux=sa;uy=ca;span=(height+dots*otherw+dotc*otherh)*0.5;}
    }else{
        if(axis==3){ux=cb;uy=0-sb;span=(otherw+dotc*width+dots*height)*0.5;}
        else{ux=sb;uy=cb;span=(otherh+dots*width+dotc*height)*0.5;}
    }
    origin=rx*ux+ry*uy; travel=mx*ux+my*uy;
    depthaxis=span-abs(origin);
    if(axis==1 || depthaxis<extra){
        extra=depthaxis;nx=ux;ny=uy;
        if(origin<0){nx=0-ux;ny=0-uy;}
    }
    if(abs(travel)<0.000000000001){
        if(depthaxis< -0.000000001){leave=-1;}
    }else{
        if(travel<0){
            near=(span-origin)/travel;far=(0-span-origin)/travel;face=1;
        }else{
            near=(0-span-origin)/travel;far=(span-origin)/travel;face=-1;
        }
        if(near>enter){enter=near;inx=ux*face;iny=uy*face;}
        if(far<leave){leave=far;}
    }
    axis=axis+1;
    if(enter>leave){axis=5;}
}
if(enter<=leave){
    if(enter>0){nx=inx;ny=iny;extra=0;}
    if(extra<0){extra=0;}
    best=enter;
}`;

// 상자 좌표계에서 원 중심의 경로를 네 면과 둥근 모서리에 대조한다.
export const circleBox = `
if(frame==3){
    sign=1;rad=width*0.5;bw=otherw*0.5;bh=otherh*0.5;bc=cb;bs=sb;
}else{
    sign=-1;rad=otherw*0.5;bw=width*0.5;bh=height*0.5;bc=ca;bs=sa;
}
px=sign*(rx*bc-ry*bs);py=sign*(rx*bs+ry*bc);
dx=sign*(mx*bc-my*bs);dy=sign*(mx*bs+my*bc);
ix=abs(px)-bw;iy=abs(py)-bh;
ex=0;ey=0;
if(ix>0){ex=ix;if(px<0){ex=0-ix;}}
if(iy>0){ey=iy;if(py<0){ey=0-iy;}}
dist=ex*ex+ey*ey;
if(dist<=rad*rad){
    best=0;
    if(dist>0){
        norm=root(dist);ax=ex/norm;ay=ey/norm;extra=rad-norm;
    }else{
        if(ix>iy){
            extra=rad-ix;ax=1;ay=0;if(px<0){ax=-1;}
        }else{
            extra=rad-iy;ax=0;ay=1;if(py<0){ay=-1;}
        }
    }
}else{
    if(iy>=rad && py*dy<0 && iy-rad<=abs(dy)){
        t=(iy-rad)/abs(dy);
        if(abs(px+t*dx)<=bw){best=t;ax=0;ay=1;if(py<0){ay=-1;}}
    }
    if(ix>=rad && px*dx<0 && ix-rad<=abs(dx)){
        t=(ix-rad)/abs(dx);
        if(t<best && abs(py+t*dy)<=bh){best=t;ax=1;ay=0;if(px<0){ax=-1;}}
    }
    if(best>1 && ix<=rad+abs(dx) && iy<=rad+abs(dy)){
        k=dx*dx+dy*dy;
        if(k>0){
            cx=bw;cy=bh;corner=1;
            while(corner<=4){
                ex=px-cx;ey=py-cy;
                m=0-ex*dx-ey*dy;
                if(m>0){
                    gap=ex*ex+ey*ey-rad*rad;
                    z=m*m-k*gap;
                    if(z>=0){
                        t=gap/(m+root(z));
                        if(t>=0 && t<=1 && t<best){
                            tx=ex+t*dx;ty=ey+t*dy;
                            if(tx*cx>=0 && ty*cy>=0){best=t;ax=tx/rad;ay=ty/rad;}
                        }
                    }
                }
                cx=0-cx;if(corner==2){cy=0-cy;}
                corner=corner+1;
            }
        }
    }
}
if(best<=1){
    nx=sign*(ax*bc+ay*bs);ny=sign*(ay*bc-ax*bs);

}`;
