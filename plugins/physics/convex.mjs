// 상대 도형의 모든 점이 처음으로 각 경계 반평면과 겹치는 공통 시간대를 구한다.
// 세 변과 네 변인 볼록 윤곽은 모든 축에서 꼭짓점을 같은 순서로 읽는다.
const planes = `
r=cell(catalog,bf,1);rend=cell(catalog,bf,2);
if(r+1<rend){r=r+1;}
if(af!=2){
    qbase=cell(catalog,af,1);qend=cell(catalog,af,2);
    if(qbase+1<qend){qbase=qbase+1;}
    corners=0;
    if(qend-qbase>=3 && qend-qbase<=4){
        q=qbase;
        if(cell(book,q,6)==1 && cell(book,q+1,6)==1 && cell(book,q+2,6)==1){
            uxone=cell(book,q,7);uyone=cell(book,q,8);q=q+1;
            uxtwo=cell(book,q,7);uytwo=cell(book,q,8);q=q+1;
            uxthree=cell(book,q,7);uythree=cell(book,q,8);q=q+1;
            if(q==qend){corners=3;}
            else if(cell(book,q,6)==1){
                uxfour=cell(book,q,7);uyfour=cell(book,q,8);corners=4;
            }
        }
    }
}
while(r<rend && enter<=leave){
    if(cell(book,r,6)==1){
        ex=cell(book,r,9)*bw;ey=cell(book,r,10)*bh;
        len=root(ex*ex+ey*ey);
        ax=(bc*ey-bs*ex)/len;ay=(0-bc*ex-bs*ey)/len;
        gap=sign*(rx*ax+ry*ay)-(cell(book,r,7)*bw*ey-cell(book,r,8)*bh*ex)/len;
        ux=aw*(ac*ax-as*ay);uy=ah*(as*ax+ac*ay);
        if(af==2){gap=gap-(abs(ux)+abs(uy))*0.5;}
        else{
            if(corners>0){
                minimum=uxone*ux+uyone*uy;
                dot=uxtwo*ux+uytwo*uy;if(dot<minimum){minimum=dot;}
                dot=uxthree*ux+uythree*uy;if(dot<minimum){minimum=dot;}
                if(corners==4){
                    dot=uxfour*ux+uyfour*uy;if(dot<minimum){minimum=dot;}
                }
            }else{
                first=1;minimum=0;q=qbase;
                while(q<qend){
                    if(cell(book,q,6)==1){
                        dot=cell(book,q,7)*ux+cell(book,q,8)*uy;
                        if(first==1 || dot<minimum){minimum=dot;first=0;}
                    }
                    q=q+1;
                }
            }
            gap=gap+minimum;
        }
        if(initial==1 || 0-gap<extra){
            extra=0-gap;nx=sign*ax;ny=sign*ay;initial=0;
        }
        drift=sign*(mx*ax+my*ay);
        if(abs(drift)<0.000000000001){
            if(gap>0.000000001){leave=-1;}
        }else{
            at=0-gap/drift;
            if(drift<0){
                if(at>enter){enter=at;inx=sign*ax;iny=sign*ay;}
            }else{if(at<leave){leave=at;}}
        }
    }
    r=r+1;
}`;
export const convex = `
enter=0;leave=1;initial=1;
if(ca==1 && cb==1 && sa==0 && sb==0){
    ra=cell(catalog,frame,1);rb=cell(catalog,otherf,1);
    if(rx+cell(book,ra,1)*width>cell(book,rb,2)*otherw+abs(mx) ||
       rx+cell(book,ra,2)*width<cell(book,rb,1)*otherw-abs(mx) ||
       ry+cell(book,ra,3)*height>cell(book,rb,4)*otherh+abs(my) ||
       ry+cell(book,ra,4)*height<cell(book,rb,3)*otherh-abs(my)){leave=-1;}
}
sign=1;
while(sign>=-1 && enter<=leave){
    if(sign==1){
        aw=width;ah=height;af=frame;ac=ca;as=sa;
        bw=otherw;bh=otherh;bf=otherf;bc=cb;bs=sb;
    }else{
        aw=otherw;ah=otherh;af=otherf;ac=cb;as=sb;
        bw=width;bh=height;bf=frame;bc=ca;bs=sa;
    }
    ${planes}
    sign=sign-2;
}
if(enter<=leave){
    best=enter;
    if(enter>0){nx=inx;ny=iny;extra=0;}
    if(extra<0){extra=0;}
}`;

// 오목 윤곽의 시작 겹침은 꼭짓점 포함 검사만으로 찾을 수 없다.
export function crossing(walk) {
    return `
if(sign==1 && best>0){
    exa=cell(book,q,9)*aw;eya=cell(book,q,10)*ah;
    xw=exa*ac+eya*as;yw=eya*ac-exa*as;
    eu=(xw*bc-yw*bs)/bw;ev=(xw*bs+yw*bc)/bh;
    x1=px;x2=px+eu;if(eu<0){x1=x2;x2=px;}
    y1=py;y2=py+ev;if(ev<0){y1=y2;y2=py;}
    ${walk(
        'r',
        'bf',
        null,
        'x1',
        'x2',
        'y1',
        'y2',
        `
        exb=cell(book,r,9);eyb=cell(book,r,10);
        det=eu*eyb-ev*exb;
        if(abs(det)>0.000000000001){
            ix=cell(book,r,7)-px;iy=cell(book,r,8)-py;
            a=(ix*eyb-iy*exb)/det;b=(ix*ev-iy*eu)/det;
            // 끝점이 다른 변을 타고 갈 때 생기는 반올림 오차는 꼭짓점 검사에 맡긴다.
            if(a>0 && a<1 && b>0 && b<1 &&
               ((a>0.0000000001 && a<0.9999999999 && b>0.0000000001 && b<0.9999999999) ||
                ma<0 || masses[j]<0)){
                tx=eyb*bh;ty=0-exb*bw;len=root(tx*tx+ty*ty);
                ax=(bc*tx+bs*ty)/len;ay=(bc*ty-bs*tx)/len;
                if((pass==0 || ax*sb+ay*cb>0.5) && (selfpass==0 || ax*sa+ay*ca< -0.5)){
                    best=0;extra=0;nx=ax;ny=ay;r=rend;
                }
            }
        }`,
    )}
}`;
}
