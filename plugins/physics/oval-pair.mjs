// 같은 비율·방향이면 중심이 닿는 경계도 타원이다. 역확대 좌표에서 처음 닿는 시각을 구한다.
const similar = `
aw=width+otherw;ah=height+otherh;
px=(rx*ca-ry*sa)/aw;py=(rx*sa+ry*ca)/ah;
du=(mx*ca-my*sa)/aw;dv=(mx*sa+my*ca)/ah;
gap=px*px+py*py-0.25;
if(gap<=0.000000000001){best=0;}else{
    dot=0-px*du-py*dv;
    if(dot>0){
        zz=dot*dot-gap*(du*du+dv*dv);
        if(zz>=0){best=gap/(dot+root(zz));}
    }
}
if(best<=1.0000000001){
    u=px+du*best;v=py+dv*best;tx=u/aw;ty=v/ah;
    norm=root(tx*tx+ty*ty);
    if(norm>0){
        nx=(tx*ca+ty*sa)/norm;ny=(tx*sa-ty*ca)/norm;
        if(best==0){len=root(px*px+py*py);extra=(0.5-len)*len/norm;}
    }else{
        nx=sa;ny=ca;extra=ah*0.5;
        if(aw<ah){nx=ca;ny=0-sa;extra=aw*0.5;}
    }
}`;

// 타원의 대칭행렬 A와 바깥 법선 n이 주어지면 접점은 An / sqrt(n·An)이다.
function coefficients(prefix, w, h, c, s) {
    return `
    aw=${w}*${w}*0.25;ah=${h}*${h}*0.25;
    ${prefix}xx=aw*${c}*${c}+ah*${s}*${s};
    ${prefix}xy=(ah-aw)*${s}*${c};
    ${prefix}yy=aw*${s}*${s}+ah*${c}*${c};`;
}
function product(k) {
    return `
    ${k}x=${k}xx*ux+${k}xy*uy;
    ${k}y=${k}xy*ux+${k}yy*uy;
    ${k}len=root(ux*${k}x+uy*${k}y);`;
}
const measure = product('oa') + product('ob');
// 두 접점의 합은 볼록 경계다. 진행 방향을 향한 반쪽을 따라 횡좌표가 단조롭게 변한다.
// 두 법선의 단위벡터 합을 쓰면 각도를 다시 반올림하지 않고 구간을 절반으로 줄일 수 있다.
const unequal = `
${coefficients('oa', 'width', 'height', 'ca', 'sa')}
${coefficients('ob', 'otherw', 'otherh', 'cb', 'sb')}
radius=width;if(height>radius){radius=height;}
diameter=otherw;if(otherh>diameter){diameter=otherh;}
radius=(radius+diameter)*0.5;
offset=root(rx*rx+ry*ry);
sweep=root(mx*mx+my*my);
phase=0;
if(offset>radius+0.000000001){phase=1;}
while(phase<=1 && best>1){
    valid=1;
    if(phase==0){
        ex=0;ey=1;
        if(offset>0){ex=rx/offset;ey=ry/offset;}
        q=0;
    }else{
        if(sweep==0){valid=0;}
        else{
            ex=0-mx/sweep;ey=0-my/sweep;
            ux=0-ey;uy=ex;q=rx*ux+ry*uy;
            ${measure}
            if(abs(q)>oalen+oblen+0.0000000001){valid=0;}
        }
    }
    if(valid==1){
        ux=ex;uy=ey;lx=ey;ly=0-ex;hx=0-ey;hy=ex;
        trial=0;
        while(trial<44){
            ${measure}
            px=oax/oalen+obx/oblen;py=oay/oalen+oby/oblen;
            diff=ex*py-ey*px-q;
            trial=trial+1;
            if(abs(diff)<0.0000000000001 || trial>=44){trial=44;}
            else{
                if(diff>0){hx=ux;hy=uy;}else{lx=ux;ly=uy;}
                u=lx+hx;v=ly+hy;len=root(u*u+v*v);ux=u/len;uy=v/len;
            }
        }
        if(phase==0){
            depth=oalen+oblen-rx*ux-ry*uy;
            if(depth>=-0.000000001){best=0;nx=ux;ny=uy;extra=depth;}
        }else{
            t=((rx-px)*ex+(ry-py)*ey)/sweep;
            if(t>=-0.0000000001 && t<=1.0000000001){nx=ux;ny=uy;best=t;}
        }
    }
    phase=phase+1;
}`;
export const ovals = `
if(width*otherh==height*otherw && ca*sb==sa*cb){
    ${similar}
}else{
    ${unequal}
}`;
