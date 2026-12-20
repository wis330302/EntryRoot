// 오목한 도형을 이루는 볼록 조각 쌍이 가로·세로 이동을 막는 구간을 구한다.
// 처음 위치와 이어진 구간만 합쳐 빈 공간이나 멀리 떨어진 조각까지 밀리지 않게 한다.
const corners = ['a', 'b', 'c', 'd'];
function vertices(label, row, w, h, c, s, offsetX, offsetY) {
    return corners
        .map(
            (name, k) => `
        ux=cell(book,${row},${k * 2 + 1})*${w};uy=cell(book,${row},${k * 2 + 2})*${h};
        ${label}x${name}=${offsetX}ux*${c}+uy*${s};
        ${label}y${name}=${offsetY}uy*${c}-ux*${s};`,
        )
        .join('');
}
function halfPlane(axis, lo, hi) {
    return `
        if(abs(${axis})<=scale*0.000000000001){
            if(gap>=0-scale*0.000000001){${lo}=spanlimit;}
        }else{
            point=0-gap/${axis};
            if(${axis}<0){
                if(point>${lo}){${lo}=point;}
            }else{if(point<${hi}){${hi}=point;}}
        }`;
}
function joinRange(lo, hi, start, end, misslo, misshi) {
    return `
        if(${lo}<${hi}-0.00000001){
            if(${lo}>=${end}-0.00000001){
                if(${lo}<${misshi}){${misshi}=${lo};}
            }else if(${hi}<=${start}+0.00000001){
                if(${hi}>${misslo}){${misslo}=${hi};}
            }else{
                if(${lo}<${start}){${start}=${lo};}
                if(${hi}>${end}){${end}=${hi};}
            }
        }`;
}
function surfaces(a, b) {
    return `
    ex=${b}xd;ey=${b}yd;
    ${corners.map((name) => 'u' + name + '=' + a + 'x' + name + ';v' + name + '=' + a + 'y' + name + ';').join('')}
    ${corners.map((name) => 'seg' + name + '=' + b + 'x' + name + ';end' + name + '=' + b + 'y' + name + ';').join('')}`;
}
const interval = `
    xstart=0-spanlimit;xend=spanlimit;ystart=xstart;yend=xend;
    sign=1;
    while(sign>=-1 && (xstart<xend || ystart<yend)){
        if(sign==1){${surfaces('part', 'peer')}}else{${surfaces('peer', 'part')}}
        face=1;
        while(face<=4 && (xstart<xend || ystart<yend)){
            if(face==1){tx=sega;ty=enda;}
            else if(face==2){tx=segb;ty=endb;}
            else if(face==3){tx=segc;ty=endc;}
            else{tx=segd;ty=endd;}
            ax=ty-ey;ay=ex-tx;ex=tx;ey=ty;
            scale=abs(ax)+abs(ay);
            if(scale>0){
                minimum=ua*ax+va*ay;
                dot=ub*ax+vb*ay;if(dot<minimum){minimum=dot;}
                dot=uc*ax+vc*ay;if(dot<minimum){minimum=dot;}
                dot=ud*ax+vd*ay;if(dot<minimum){minimum=dot;}
                gap=minimum-ax*ex-ay*ey;
                if(sign<0){ax=0-ax;ay=0-ay;}
                ${halfPlane('ax', 'xstart', 'xend')}
                ${halfPlane('ay', 'ystart', 'yend')}
            }
            face=face+1;
        }
        sign=sign-2;
    }
    ${joinRange('xstart', 'xend', 'xlow', 'xhigh', 'west', 'east')}
    ${joinRange('ystart', 'yend', 'ylow', 'yhigh', 'south', 'north')}
`;
// x 방향으로도 아직 닿지 못하는 조각은 y 이동만으로 겹치지 않는다.
// 나중에 연결 구간이 넓어지면 건너뛴 쪽부터 다시 검사한다.
const separate = `
near=1;
if(lo>xhigh+guard){
    near=0;
    if(lo-guard<east){east=lo-guard;}
}else if(hi<xlow-guard){
    near=0;
    if(hi+guard>west){west=hi+guard;}
}`;
export const escape = `
if(round==1 && (best<=0.0000000001 || depart==1) && pass==0 && selfpass==0 && ma>=0 && masses[j]>=0 && ma+masses[j]>0){
    acell=0-cell(book,cell(catalog,frame,1),6);bcell=0-cell(book,cell(catalog,otherf,1),6);
    if(acell>1 && bcell>1){
        aend=cell(book,acell,9);bend=cell(book,bcell,9);
        spanlimit=1+halfx+halfy+peerx+peery+abs(rx)+abs(ry);
        xlow=0;xhigh=0;ylow=0;yhigh=0;
        guarda=0;guardb=0;guard=spanlimit*0.000000001+0.0000001;
        if(sa==0 && ca==1 && aend>acell+1){guarda=1;}
        if(sb==0 && cb==1 && bend>bcell+1){guardb=1;}
        readyA=0;readyB=0;rejoin=1;
        while(rejoin==1){
            east=spanlimit;west=0-spanlimit;north=east;south=west;
            pa=acell;
            while(pa<aend){
                lower=rx-halfx;upper=rx+halfx;
                if(guarda==1){
                    startx=cell(book,pa,10);endx=cell(book,pa,11);
                    if(startx<endx){lower=rx+startx*width;upper=rx+endx*width;}
                }
                pb=bcell;
                while(pb<bend){
                    near=1;
                    if(guarda==1 || guardb==1){
                        lo=0-peerx-upper;hi=peerx-lower;
                        if(guardb==1){
                            startx=cell(book,pb,10);endx=cell(book,pb,11);
                            if(startx<endx){lo=startx*otherw-upper;hi=endx*otherw-lower;}
                        }
                        ${separate}
                    }
                    if(near==1){
                        if(readyA!=pa){
                            ${vertices('part', 'pa', 'width', 'height', 'ca', 'sa', 'rx+', 'ry+')}
                            readyA=pa;
                        }
                        if(readyB!=pb){
                            ${vertices('peer', 'pb', 'otherw', 'otherh', 'cb', 'sb', '', '')}
                            readyB=pb;
                        }
                        ${interval}
                    }
                    pb=pb+1;
                }
                pa=pa+1;
            }
            rejoin=0;
            if(xhigh>east+0.00000001 || xlow<west-0.00000001 || yhigh>north+0.00000001 || ylow<south-0.00000001){rejoin=1;}
        }
        if(xhigh>0 && yhigh>0){
            best=0;extra=yhigh;nx=0;ny=1;
            if(0-ylow<extra-0.000000001 || (ma==0 && 0-ylow<=extra+0.000000001)){extra=0-ylow;ny=-1;}
            if(xhigh<extra-0.000000001){extra=xhigh;nx=1;ny=0;}
            if(0-xlow<extra-0.000000001 || (nx==1 && ma==0 && 0-xlow<=extra+0.000000001)){extra=0-xlow;nx=-1;ny=0;}
        }
    }
}`;

// 단위원으로 바꾼 타원은 모서리를 반지름만큼 이동하고 끝에 반원을 붙인 윤곽에 닿는다.
function cap(x, y, span, lo, hi) {
    return `
        if(abs(${y})<0.5){
            padlen=root(0.25-${y}*${y});
            limitlo=(${x}-padlen)*${span};limithi=(${x}+padlen)*${span};
            if(limitlo<${lo}){${lo}=limitlo;}
            if(limithi>${hi}){${hi}=limithi;}
        }`;
}
function offset(x, y, dir, cross, nx, ny, span, lo, hi) {
    return `
        if(abs(${cross})>0.000000000001){
            at=(0-${y}-${ny})/${cross};
            if(at>=0 && at<=1){
                along=(${x}+${nx}+at*${dir})*${span};
                if(${nx}<0 && along<${lo}){${lo}=along;}
                if(${nx}>0 && along>${hi}){${hi}=along;}
            }
        }`;
}
export const escapeOval = `
if(round==1 && extra>0.00000001 && pass==0 && selfpass==0 && ma>=0 && masses[j]>=0 && ma+masses[j]>0){
    rootrow=cell(catalog,bf,1);
    acell=0-cell(book,rootrow,6);
    if(acell>1 && cell(book,rootrow,11)==0){
        aend=cell(book,acell,9);
        spanlimit=1+halfx+halfy+peerx+peery+abs(rx)+abs(ry);
        rc=ac*bc+as*bs;rs=as*bc-ac*bs;
        xlow=0;xhigh=0;ylow=0;yhigh=0;rejoin=1;
        guard=spanlimit*0.000000001+0.0000001;cutout=0;
        if(rc==1 && rs==0 && aend>acell+1){cutout=1;}
        while(rejoin==1){
            east=spanlimit;west=0-spanlimit;north=east;south=west;
            pa=acell;
            while(pa<aend){
                near=1;
                if(cutout==1){
                    startx=cell(book,pa,10);endx=cell(book,pa,11);
                    if(startx<endx){
                        lo=(startx-px)*bw-aw*0.5;hi=(endx-px)*bw+aw*0.5;
                        ${separate}
                    }
                }
                if(near==1){
                xstart=spanlimit;xend=0-spanlimit;ystart=xstart;yend=xend;
                face=1;
                while(face<=9){
                    if(face<9){
                        tx=(cell(book,pa,face)-px)*bw;ty=(cell(book,pa,face+1)-py)*bh;
                        u=(tx*rc-ty*rs)/aw;v=(tx*rs+ty*rc)/ah;
                        if(face==1){initx=u;inity=v;}
                    }else{u=initx;v=inity;}
                    if(face>1){
                        ${cap('u', 'v', 'aw', 'xstart', 'xend')}
                        ${cap('v', 'u', 'ah', 'ystart', 'yend')}
                        ex=u-ix;ey=v-iy;len=root(ex*ex+ey*ey);
                        if(len>0){
                            ax=0.5*ey/len;ay=0-0.5*ex/len;
                            ${offset('ix', 'iy', 'ex', 'ey', 'ax', 'ay', 'aw', 'xstart', 'xend')}
                            ${offset('iy', 'ix', 'ey', 'ex', 'ay', 'ax', 'ah', 'ystart', 'yend')}
                        }
                    }
                    ix=u;iy=v;face=face+2;
                }
                ${joinRange('xstart', 'xend', 'xlow', 'xhigh', 'west', 'east')}
                ${joinRange('ystart', 'yend', 'ylow', 'yhigh', 'south', 'north')}
                }
                pa=pa+1;
            }
            rejoin=0;
            if(xhigh>east+0.00000001 || xlow<west-0.00000001 || yhigh>north+0.00000001 || ylow<south-0.00000001){rejoin=1;}
        }
        if(xhigh>0 && yhigh>0){
            best=0;extra=yhigh;ax=0;ay=1;
            if(0-ylow<extra-0.000000001){extra=0-ylow;ay=-1;}
            if(xhigh<extra-0.000000001){extra=xhigh;ax=1;ay=0;}
            if(0-xlow<extra-0.000000001){extra=0-xlow;ax=-1;ay=0;}
            nx=sign*(ac*ax+as*ay);ny=sign*(ac*ay-as*ax);
        }
    }
}`;
