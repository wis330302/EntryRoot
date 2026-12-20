import { escapeOval } from './depenetrate.mjs';
// 타원을 단위원으로 보낸 좌표에서 변의 안쪽 구간과 끝점을 각각 검사한다.
// 법선은 역전치로 월드에 돌려야 가로와 세로의 확대율이 다를 때도 기울기가 맞다.
const accept = `
tx=ux/aw;ty=uy/ah;
lengthn=root(tx*tx+ty*ty);
if(lengthn>0){
    ax=sign*(ac*tx+as*ty)/lengthn;ay=sign*(ac*ty-as*tx)/lengthn;
    if((pass==0 || ax*sb+ay*cb>0.5) && (selfpass==0 || ax*sa+ay*ca< -0.5)){
        depth=penetration/lengthn;
        if(at==0 && depth<=0.00000001 && ma>=0 && masses[j]>=0 && ax*mx+ay*my>=-0.0000000001){
            if(depart==0){depart=1;awayx=ax;awayy=ay;}
        }else{
            if(at<best || (at==0 && depth>extra)){best=at;extra=depth;nx=ax;ny=ay;}
        }
    }
}`;
const edge = `
ix=(px-cell(book,r,7))*bw;iy=(py-cell(book,r,8))*bh;
ex=cell(book,r,9)*bw;ey=cell(book,r,10)*bh;
u=(ix*rc-iy*rs)/aw;v=(ix*rs+iy*rc)/ah;
eu=(ex*rc-ey*rs)/aw;ev=(ex*rs+ey*rc)/ah;
l2=eu*eu+ev*ev;len=root(l2);
ux=ev/len;uy=0-eu/len;
distance0=u*ux+v*uy;
closing0=0-ux*du-uy*dv;
if(distance0>=0 && (distance0<=0.5 || closing0>0)){
    at=0;penetration=0.5-distance0;
    if(distance0>0.5){at=(distance0-0.5)/closing0;penetration=0;}
    if(at<=1 && at<=best){
        along=(u+at*du)*eu+(v+at*dv)*ev;
        if(along>=0 && along<=l2){${accept}}
    }
}
gap=u*u+v*v-0.25;
at=2;penetration=0;
if(gap<=0){
    at=0;penetration=0.5-root(u*u+v*v);
}else{
    m=0-u*du-v*dv;
    if(m>0){
        disc=m*m-gap*travel2;
        if(disc>=0){at=gap/(m+root(disc));}
    }
}
if(at<=1 && at<=best){
    tx=u+at*du;ty=v+at*dv;len=root(tx*tx+ty*ty);
    if(len>0){ux=tx/len;uy=ty/len;${accept}}
}`;
export function ellipsePolygon(walk, contains) {
    return `
if(frame==3){
    sign=1;aw=width;ah=height;ac=ca;as=sa;
    bw=otherw;bh=otherh;bf=otherf;bc=cb;bs=sb;
}else{
    sign=-1;aw=otherw;ah=otherh;ac=cb;as=sb;
    bw=width;bh=height;bf=frame;bc=ca;bs=sa;
}
px=sign*(rx*bc-ry*bs)/bw;py=sign*(rx*bs+ry*bc)/bh;
${contains}
if(best==0){
    tx=aw*(nx*ac-ny*as);ty=ah*(nx*as+ny*ac);
    extra=extra+0.5*root(tx*tx+ty*ty);
}else{
    rc=ac*bc+as*bs;rs=as*bc-ac*bs;
    du=sign*(mx*ac-my*as)/aw;dv=sign*(mx*as+my*ac)/ah;travel2=du*du+dv*dv;
    padx=(abs(mx*bc-my*bs)+0.5*(abs(rc)*aw+abs(rs)*ah))/bw;
    pady=(abs(mx*bs+my*bc)+0.5*(abs(rs)*aw+abs(rc)*ah))/bh;
    left=px-padx;right=px+padx;low=py-pady;high=py+pady;
    ${walk('r', 'bf', null, 'left', 'right', 'low', 'high', edge)}
}
${escapeOval}`;
}
