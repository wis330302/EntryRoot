import { ridge, tiltedRidge, secondSupport } from './terrain.mjs';
import { escape } from './depenetrate.mjs';
import { convex, crossing } from './convex.mjs';
import { ovals } from './oval-pair.mjs';
import { ellipsePolygon } from './ellipse.mjs';
import { circleBox, rotatedBoxes } from './primitives.mjs';

// 꼭짓점마다 같은 윤곽을 검사한다. 맨 위 구간은 한 번만 읽고, 조건이 맞으면 그 아래 행부터 순회한다.
function walk(n, start, stop, minx, maxx, miny, maxy, inner, cached = false, present = false) {
    const head = cached
        ? `
    if(leftbound<=${maxx} && rightbound>=${minx} && lowbound<=${maxy} && highbound>=${miny}){
        ${n}=firstedge;`
        : `
    ${n}=cell(catalog,${start},1);
    ${n}end=cell(catalog,${start},2);`;
    const horizontal = n === 'r' && minx === 'px' && maxx === 'rightbound' && miny === 'py' && maxy === 'py';
    // 수평 반직선의 오른쪽 한계는 윤곽 전체의 최댓값이다. 하위 행은 그보다 멀 수 없다.
    const reject = horizontal
        ? `if(cell(book,r,3)>py || cell(book,r,4)<py){r=cell(book,r,5);}
        else if(cell(book,r,2)<px){r=cell(book,r,5);}`
        : `if(cell(book,${n},2)<${minx}){${n}=cell(book,${n},5);}
        else if(cell(book,${n},1)>${maxx}){${n}=cell(book,${n},5);}
        else if(cell(book,${n},3)>${maxy}){${n}=cell(book,${n},5);}
        else if(cell(book,${n},4)<${miny}){${n}=cell(book,${n},5);}`;
    return (
        (present ? `${n}=firstedge;` : head) +
        `
    while(${n}<${n}end){
        ${reject}else{
            if(cell(book,${n},6)==1){${inner}}
            ${n}=${n}+1;
        }
    }${cached && !present ? '}' : ''}`
    );
}
const edges = (...args) => walk(...args, true);
const enclosed = (...args) => walk(...args, true, true);
const edgeHit = (x, y) => `
cross=dy*ex-dx*ey;
if(cross>0.000000000001){
    ix=px-${x}; iy=py-${y};
    start=ix*ey-iy*ex;
    if(start>=-0.000000001 && start<=cross && start<=cross*best){
        along=ix*dy-iy*dx;
        if(along>=-0.000000001 && along<=cross+0.000000001){
            tx=ey*bh; ty=0-ex*bw;
            norm=root(tx*tx+ty*ty);
            ax=sign*(bc*tx+bs*ty)/norm;
            ay=sign*(bc*ty-bs*tx)/norm;
            if((pass==0 || ax*sb+ay*cb>0.5) && (selfpass==0 || ax*sa+ay*ca< -0.5)){
                best=start/cross; nx=ax; ny=ay;
            }
        }
    }
}`;
const edgeTest = 'ex=cell(book,r,9); ey=cell(book,r,10);' + edgeHit('cell(book,r,7)', 'cell(book,r,8)');
// 사각형은 고정된 네 변 중 진행 방향을 마주 보는 면만 이전 순서로 비교한다.
const boxEdges = `
if(left<=0.5 && right>=-0.5 && low<=0.5 && high>=-0.5){
    if(dx>0 && left<=-0.5){ex=0;ey=-1;${edgeHit('(-0.5)', '0.5')}}
    if(dy>0 && low<=-0.5){ex=1;ey=0;${edgeHit('(-0.5)', '(-0.5)')}}
    if(dy<0 && high>=0.5){ex=-1;ey=0;${edgeHit('0.5', '0.5')}}
    if(dx<0 && right>=0.5){ex=0;ey=1;${edgeHit('0.5', '(-0.5)')}}
}`;
const lookupTest = (visit) => {
    const filtered = (visit === edges ? enclosed : visit)(
        'r',
        'bf',
        null,
        'left',
        'right',
        'low',
        'high',
        edgeTest,
    );
    const scan =
        visit !== edges
            ? filtered
            : `
if(leftbound<=right && rightbound>=left && lowbound<=high && highbound>=low){
    if(left<=leftbound && right>=rightbound && low<=lowbound && high>=highbound){
        r=firstedge;
        while(r<rend){
            if(cell(book,r,6)==1){${edgeTest}}
            r=r+1;
        }
    }else{${filtered}}
}`;
    return (
        `
left=px; right=px+dx; low=py; high=py+dy;
if(dx<0){left=right; right=px;}
if(dy<0){low=high; high=py;}
` + (visit === edges ? `if(bf==2 && firstedge+4==rend){${boxEdges}}else{${scan}}` : scan)
    );
};
const pointTest = (distanceOnly) =>
    `
unit=cell(catalog,bf,5);
loc=(px-cell(catalog,bf,4))*unit;
if(unit>0 && dy<0){
    base=cell(catalog,bf,3);
    bins=cell(catalog,bf,7);
    if(dx==0){bin=floor(loc);}
    if(dx!=0){
        drift=dx/dy;
        bin=floor(loc+drift*(cell(catalog,bf,6)-py)*unit);
        if(bin>=0 && bin<bins){
            bin=floor(loc+drift*(cell(sky,base+bin,4)-py)*unit);
        }
    }
    if(bin>=0 && bin<bins){
        row=base+bin;
        slope=cell(sky,row,2);
        gap=py-slope*px-cell(sky,row,3);
        fall=slope*dx-dy;
        if(dx!=0 && fall>0 && gap>=0){
            guess=px+dx*(gap/fall);oldrow=row;
            if(guess>=cell(sky,row,6) && bin+1<bins){row=row+1;}
            else{if(guess<=cell(sky,row,5) && bin>0){row=row-1;}}
            if(row!=oldrow){
                slope=cell(sky,row,2);gap=py-slope*px-cell(sky,row,3);
                fall=slope*dx-dy;
            }
        }
        if(fall>0 && gap>=0 && gap<=fall){
            t=gap/fall;
            hitx=px+t*dx;
            if((dx==0 && cell(sky,row,1)>0) ||
               (abs(dx)<(0-dy)*cell(sky,row,7) && hitx>cell(sky,row,5) && hitx<cell(sky,row,6))){
                ${distanceOnly ? 'if(pass==0){best=t;}else{' : ''}
                tx=0-slope*bh; norm=root(tx*tx+bw*bw);
                ay=sign*(bc*bw-bs*tx)/norm;ax=sign*(bc*tx+bs*bw)/norm;
                if((pass==0 || ax*sb+ay*cb>0.5) && (selfpass==0 || ax*sa+ay*ca< -0.5)){
                    if(t<=best){best=t;nx=ax;ny=ay;}
                }
                ${distanceOnly ? '}' : ''}
            }
        }
    }
}
if(best>1){` +
    lookupTest(walk) +
    `}`;
// 정지점 오른쪽의 위·아래 교차수를 합치면 겹친 조각도 내부로 남는다.

const inside = (defer, visit = walk) =>
    `
    winding=0; nearest=0; found=0;
    ` +
    visit(
        'r',
        'bf',
        null,
        'px',
        'rightbound',
        'py',
        'py',
        `
        ex=cell(book,r,9);ey=cell(book,r,10);
        ix=px-cell(book,r,7);iy=py-cell(book,r,8);
        sideval=ix*ey-iy*ex;
        // 한 꼭짓점은 아래 끝을 포함하는 변에서만 센다. 뺄셈으로 끝점을 복원하면 순정 반올림 탓에 이웃 변끼리 엇갈린다.
        if(py<cell(book,r,4)){
            if(ey>0 && sideval<0){winding=winding+1;}
            if(ey<0 && sideval>0){winding=winding-1;}
        }
        if(abs(sideval)<=0.000000000001){
            dot=ix*ex+iy*ey;
            if(dot>=0 && dot<=ex*ex+ey*ey){
                found=1;nearx=ey*bh;neary=0-ex*bw;nearest=0;
            }
        }
        if(found==0 && ey>0 && sideval<=0 && iy>=0 && iy<=ey){
            if(nearest==0 || 0-sideval/ey<nearest){
                nearest=0-sideval/ey;nearx=ey*bh;neary=0-ex*bw;
            }
        }`,
    ) +
    `
    if(found==1 || (winding!=0 && nearest>0)){
        norm=root(nearx*nearx+neary*neary);
        pushgap=nearest*bw*nearx/norm;
        if(found==0){
            pushlox=px-pushgap/bw; pushhix=px+pushgap/bw;
            pushloy=py-pushgap/bh; pushhiy=py+pushgap/bh;
            ` +
    visit(
        'r',
        'bf',
        null,
        'pushlox',
        'pushhix',
        'pushloy',
        'pushhiy',
        `
                ex=cell(book,r,9);ey=cell(book,r,10);
                ix=px-cell(book,r,7);iy=py-cell(book,r,8);
                sideval=ix*ey-iy*ex;
                if(sideval<0){
                    pushdot=ix*ex*bw*bw+iy*ey*bh*bh;
                    if(pushdot>=0 && pushdot<=ex*ex*bw*bw+ey*ey*bh*bh){
                        pushx=ey*bh; pushy=0-ex*bw;
                        pushlen=root(pushx*pushx+pushy*pushy);
                        pushd=0-sideval*bw*bh/pushlen;
                        if(pushd<pushgap){pushgap=pushd;nearx=pushx;neary=pushy;norm=pushlen;}
                    }
                }`,
    ) +
    `

        }
        ax=sign*(bc*nearx+bs*neary)/norm;
        ay=sign*(bc*neary-bs*nearx)/norm;
        if((pass==0 || ax*sb+ay*cb>0.5) && (selfpass==0 || ax*sa+ay*ca< -0.5)){
            ${
                defer
                    ? `
            if((found==1 || (priorround<0 && oldi==i && oldj==j && pushgap<=0.00000001)) && ma>=0 && masses[j]>=0 && ax*mx+ay*my>=-0.0000000001){
                if(depart==0){depart=1;awayx=ax;awayy=ay;}
            }else{best=0;nx=ax;ny=ay;extra=pushgap;}`
                    : 'best=0;nx=ax;ny=ay;extra=pushgap;'
            }
        }
    }`;
const contains = `
rootrow=cell(catalog,bf,1);
rightbound=cell(book,rootrow,2);
if(px<=rightbound && px>=cell(book,rootrow,1) && py>=cell(book,rootrow,3) && py<=cell(book,rootrow,4)){
    ${inside(false)}
}`;
// 꼭짓점이 상자의 옆면 위를 따라갈 때 모서리와 만나는 순간을 진행을 막는 충돌로 세지 않는다.
const vertexTest =
    `
cornerx=cell(book,q,7)*aw; cornery=cell(book,q,8)*ah;
vx=ox+cornerx*ac+cornery*as;
vy=oy+cornery*ac-cornerx*as;
px=(vx*bc-vy*bs)/bw; py=(vx*bs+vy*bc)/bh;
if(flightmode>0){
    march=1;
    if(flightmode>1){
        if((dx==0 && abs(px)==0.5) || (dy==0 && abs(py)==0.5)){march=0;}
    }
    if(march==1){` +
    lookupTest(edges) +
    `}
}
if(checkstart==1 && best>0){
    if(px>=leftbound && px<=rightbound && py>=lowbound && py<=highbound){` +
    inside(true, enclosed) +
    `}
    ${crossing(edges)}
}`;
// 두 윤곽의 처음 경계가 분리돼 있으면 선분 사이의 시작 겹침도 없다.
const polygons =
    `
checkstart=0;
if(abs(rx)<=halfx+peerx+0.000001 && abs(ry)<=halfy+peery+0.000001){checkstart=1;}
sign=1;
while(sign>=-1){
    if(sign==1){
        aw=width; ah=height; af=frame; ac=ca; as=sa;
        bw=otherw; bh=otherh; bf=otherf; bc=cb; bs=sb;
    }else{
        aw=otherw; ah=otherh; af=otherf; ac=cb; as=sb;
        bw=width; bh=height; bf=frame; bc=ca; bs=sa;
    }
    ox=sign*rx; oy=sign*ry;
    dx=sign*(mx*bc-my*bs)/bw;
    dy=sign*(mx*bs+my*bc)/bh;
    rootrow=cell(catalog,bf,1);rend=cell(catalog,bf,2);
    firstedge=rootrow;
    if(rootrow+1<rend){firstedge=rootrow+1;}
    flightmode=0;
    if(dx!=0 || dy!=0){
        flightmode=1;
        if(bf==2 && (dx==0 || dy==0)){flightmode=2;}
    }
    leftbound=cell(book,rootrow,1);rightbound=cell(book,rootrow,2);
    lowbound=cell(book,rootrow,3);highbound=cell(book,rootrow,4);
    if(ac==1 && as==0 && bc==1 && bs==0){
        // 두 시점이 차지하는 범위만 남긴다. 반대쪽 끝은 원래 경계 그대로다.
        xlo=leftbound*bw-ox; xhi=rightbound*bw-ox;
        ylo=lowbound*bh-oy; yhi=highbound*bh-oy;
        if(sign*mx>0){xlo=xlo-sign*mx;}else{xhi=xhi-sign*mx;}
        if(sign*my>0){ylo=ylo-sign*my;}else{yhi=yhi-sign*my;}
        xlo=(xlo-0.000001)/aw; xhi=(xhi+0.000001)/aw;
        ylo=(ylo-0.000001)/ah; yhi=(yhi+0.000001)/ah;
    }else{
        pushu=0.5*sign*(ac*mx-as*my);pushv=0.5*sign*(as*mx+ac*my);
        cx=(oy*as-ox*ac-pushu)/aw; cy=(0-ox*as-oy*ac-pushv)/ah;
        align=abs(ac*bc+as*bs);twist=abs(ac*bs-as*bc);
        farx=cell(catalog,bf,8)*bw;fary=cell(catalog,bf,9)*bh;
        marginrot=(farx+fary+abs(ox)+abs(oy)+abs(mx)+abs(my))*0.000000000001+0.000001;
        spanx=(align*farx+twist*fary+abs(pushu)+marginrot)/aw;
        spany=(twist*farx+align*fary+abs(pushv)+marginrot)/ah;
        xlo=cx-spanx; xhi=cx+spanx; ylo=cy-spany; yhi=cy+spany;
    }
    ` +
    walk('q', 'af', null, 'xlo', 'xhi', 'ylo', 'yhi', vertexTest) +
    `
    sign=sign-2;
}`;
const beam = (distanceOnly) => `
sign=1; bw=otherw; bh=otherh; bf=otherf; bc=cb; bs=sb;
px=(rx*bc-ry*bs)/bw; py=(rx*bs+ry*bc)/bh;
dx=(mx*bc-my*bs)/bw; dy=(mx*bs+my*bc)/bh;
if(pass==0){${contains}}
if(best>1){${pointTest(distanceOnly)}}`;
// 두 시점의 외곽이 같은 빈 구간 안이면 중간에 닿을 수 있는 면은 바닥뿐이다.
// 상자 전체가 채워진 아래 띠 안에서만 움직이면 안쪽의 꼭짓점과 홈은 접촉하지 않는다.
const baseStrip = `
shelfrow=cell(catalog,flat,1);
baseheight=cell(book,shelfrow,9);
if(baseheight>0 && cell(book,shelfrow,6)<=0 && selfpass==0 && pass==0){
    bottom=cell(book,shelfrow,3)*fh;
    if(footy<=bottom && footy+halfh+(travely+abs(travely))*0.5<bottom+baseheight*fh-0.00000001){
        known=1;
        leftedge=cell(book,shelfrow,1)*fw-halfw;
        rightedge=cell(book,shelfrow,2)*fw+halfw;
        bottom=bottom-halfh;
        if(footy>=bottom && footx>=leftedge && footx<=rightedge){
            best=0;ny=0-up;extra=footy-bottom;
            if(extra>0.00000001 && total>2){
                body=i;if(up<0){body=j;}
                if(masses[body]>0){
                    floorbody=pys[body]-halfh;
                    trial=1;
                    while(trial<=total){
                        if(figure[trial]==-2 && masses[trial]==0 && turn[trial]==0 && mys[trial]==0 &&
                           abs(pxs[body]-pxs[trial])<halfw+wide[trial]*0.5){
                            floorroom=floorbody-pys[trial]-tall[trial]*0.5;
                            if(floorroom>=-0.00000001 && floorroom<extra-0.00000001){
                                extra=rightedge-leftedge;trial=total;
                            }
                        }
                        trial=trial+1;
                    }
                }
            }
            if(footx-leftedge<extra){extra=footx-leftedge;nx=0-up;ny=0;}
            if(rightedge-footx<extra){extra=rightedge-footx;nx=up;ny=0;}
            if(nx!=0 && total>2){
                body=i;wall=j;
                if(up<0){body=j;wall=i;}
                if(masses[body]>0 && masses[wall]==0 && mxs[wall]==0){
                    stance="l";if(nx*up>0){stance="r";}
                    if(find(support[body],stance)==0){support[body]=join(support[body],stance);}
                }
            }
        }else{
            if(travely>0 && footy<bottom && footy+travely>=bottom){
                t=(bottom-footy)/travely;
                if(footx+travelx*t>=leftedge && footx+travelx*t<=rightedge){best=t;ny=0-up;}
            }
            if(travelx>0 && footx<leftedge && footx+travelx>=leftedge){
                t=(leftedge-footx)/travelx;
                if(t<best && footy+travely*t>=bottom){best=t;nx=0-up;ny=0;}
            }
            if(travelx<0 && footx>rightedge && footx+travelx<=rightedge){
                t=(rightedge-footx)/travelx;
                if(t<best && footy+travely*t>=bottom){best=t;nx=up;ny=0;}
            }
        }
    }
}`;
// 직교 윤곽의 옆면 전체가 차 있고 바깥에서 먼저 그 면에 도달하면 꼭짓점을 따로 검사할 필요가 없다.
const sideStrip = `
if(known==0 && selfpass==0 && pass==0 && cell(book,shelfrow,6)<=0){
    gap=cell(book,shelfrow,1)*fw-footx-halfw;inward=travelx;outward=0-up;
    if(gap>=-0.00000001){rim=cell(book,shelfrow,7);}
    else{
        gap=footx-halfw-cell(book,shelfrow,2)*fw;
        inward=0-travelx;outward=up;rim=cell(book,shelfrow,8);
    }
    if(rim>0 && gap>=-0.00000001){
        lefty=cell(book,shelfrow,3)*fh-halfh;
        righty=cell(book,shelfrow,4)*fh+halfh;
        if(gap<=0 && footy>lefty+0.00000001 && footy<righty-0.00000001){
            known=1;best=0;nx=outward;extra=0-gap;
        }else if(gap>=0 && inward>0 && gap<=inward){
            t=gap/inward;passy=footy+travely*t;
            if(passy>lefty+0.00000001 && passy<righty-0.00000001){
                known=1;best=t;nx=outward;
            }
        }
    }
}`;
// 상자 밑면이 최고 수평 변을 덮으면 그 높이에서 미끄러져도 안쪽 모서리에 걸리지 않는다.
const highest =
    `
if(known==0){
    crown=cell(book,shelfrow,4);
    gap=footy-halfh-crown*fh;
    if(gap>=-0.00000001){
        if(gap>0 && gap+travely>0){known=1;}
        else{
            t=0;if(gap>0){t=(0-gap)/travely;}
            crossingx=footx+travelx*t;
            caplo=(crossingx-halfw+0.00000001)/fw;caphi=(crossingx+halfw-0.00000001)/fw;
            if(caplo<caphi){
                ` +
    walk(
        'cap',
        'flat',
        null,
        'caplo',
        'caphi',
        'crown',
        'crown',
        `
                if(cell(book,cap,3)==crown && cell(book,cap,1)<caphi && cell(book,cap,2)>caplo){
                    known=1;best=t;ny=up;cap=capend;
                    if(gap<0){extra=0-gap;}
                }`,
    ) +
    `
            }
        }
    }
}`;
const hill = `if(pass==0 && selfpass==0 && ma>=0 && masses[j]>=0){${ridge}}`;
const corridor =
    `
known=0;
if(sa==0 && ca==1 && sb==0 && cb==1){
    if(frame==2 && otherf>3){
        flat=otherf; fw=otherw; fh=otherh; halfw=width*0.5; halfh=height*0.5;
        footx=rx; footy=ry; travelx=mx; travely=my; up=1; skip=selfpass;
    }else{
        flat=0;
        if(otherf==2 && frame>3){
            flat=frame; fw=width; fh=height; halfw=otherw*0.5; halfh=otherh*0.5;
            footx=0-rx; footy=0-ry; travelx=0-mx; travely=0-my; up=-1; skip=pass;
        }
    }
    if(flat>3 && skip==0){
        ${baseStrip}
        ${sideStrip}
        ${highest}
        ${hill}
    }
    if(known==0 && flat>3 && skip==0){
        section=floor((footx/fw-cell(catalog,flat,4))*cell(catalog,flat,5));
        if(section>=0 && section<cell(catalog,flat,7)){
            strip=cell(catalog,flat,3)+section;
            reachx=halfw+abs(travelx);
            if(footx-reachx>cell(sky,strip,8)*fw && footx+reachx<cell(sky,strip,9)*fw &&
                footy+halfh+(travely+abs(travely))*0.5<cell(sky,strip,11)*fh){
                clearance=footy-halfh-cell(sky,strip,10)*fh;
                if(clearance>=0){
                    known=1;
                    if(clearance==0 || clearance+travely<=0){
                        ny=up;best=0;
                        if(clearance>0){best=(0-clearance)/travely;}
                    }
                }
            }
        }
    }
}else if(total>2 && selfpass==0 && pass==0 && cursor[25]==0){
    flat=0;
    if(frame==2 && otherf>3 && sb==0 && cb==1 && ma>0 && masses[j]==0 && mxs[j]==0 && mys[j]==0){
        flat=otherf;fw=otherw;fh=otherh;halfw=width*0.5;halfh=height*0.5;
        footx=rx;footy=ry;travelx=mx;travely=my;up=1;ac=ca;as=sa;
    }else if(otherf==2 && frame>3 && sa==0 && ca==1 && ma==0 && masses[j]>0 && txi==0 && tyi==0){
        flat=frame;fw=width;fh=height;halfw=otherw*0.5;halfh=otherh*0.5;
        footx=0-rx;footy=0-ry;travelx=0-mx;travely=0-my;up=-1;ac=cb;as=sb;
    }
    if(flat>3){
        radius=abs(ac)*halfw+abs(as)*halfh;
        ${tiltedRidge(false)}
        if(round==1){${secondSupport}}
        if(known==0){best=2;extra=0;nx=0;ny=0;depart=0;}
    }
}
if(known==0){` +
    polygons +
    escape +
    `}`;
// 축에 나란한 두 모양의 네 모서리는 같은 경계를 공유한다. 한 축의 거리만 나눈다.
const sideFaces = `
    if(mx<0 && rx>=w && rx+mx<=w){
        t=(w-rx)/mx;
        if(t<best && abs(ry+my*t)<h-0.00000001){best=t; nx=1; ny=0;}
    }
    if(mx>0 && rx<=0-w && rx+mx>=0-w){
        t=(0-w-rx)/mx;
        if(t<best && abs(ry+my*t)<h-0.00000001){best=t; nx=-1; ny=0;}
    }
    if(best>1 && abs(rx)<=w && abs(ry)<=h){
        best=0;
        if(w-abs(rx)<h-abs(ry)-0.0000000001 || (abs(rx)==w && abs(ry)==h && mx==0 && my!=0)){
            nx=1; ny=0;if(rx< -0.0000000001){nx=-1;}extra=w-abs(rx);
        }else{
            nx=0; ny=1;if(ry< -0.0000000001){ny=-1;}extra=h-abs(ry);
        }
    }`;
const glide = 'best=(abs(rx)-w)/abs(mx);ny=1;if(ry<0){ny=-1;}';
const topAndBottom = (solid) => `
if(my<0 && ry>=h && ry+my<=h${solid ? '' : ' && selfpass==0'}){
    t=(h-ry)/my;
    if(abs(rx+mx*t)<=w){best=t; nx=0; ny=1;}
}
if(my>0 && ry<=0-h && ry+my>=0-h${solid ? '' : ' && pass==0'}){
    t=(0-h-ry)/my;
    if(abs(rx+mx*t)<=w){best=t; nx=0; ny=-1;}
}
if(my==0 && abs(abs(ry)-h)<=0.00000001 && abs(rx)>w && rx*mx<0 && abs(rx)-w<=abs(mx)){
    ${solid ? glide : 'if((ry>=0 && selfpass==0) || (ry<0 && pass==0)){' + glide + '}'}
}`;
const boxes = (ray) => `
w=(width+otherw)*0.5; h=(height+otherh)*0.5;
${topAndBottom(false)}
if(pass==1){
    if(selfpass==0 && my<=0 && abs(ry-h)<0.00000001 && abs(rx)<w){best=0;ny=1;${ray ? '' : 'if(ma>0 && masses[j]==0 && total>2 && mys[j]==0 && find(support[i],"u")==0){support[i]=join(support[i],"u");}'}}
}else if(selfpass==1){
    if(my>=0 && abs(ry+h)<0.00000001 && abs(rx)<w){best=0;ny=-1;${ray ? '' : 'if(ma==0 && masses[j]>0 && total>2 && mys[i]==0 && find(support[j],"u")==0){support[j]=join(support[j],"u");}'}}
}else{
    ${sideFaces}
}`;
// 처음부터 이어진 축 정렬 상자에는 회전과 통과 방향 확인이 필요 없다.
export const solidPair = `
    rx=xi-pxs[j];mx=txi-mxs[j];w=(width+wide[j])*0.5;
    if(abs(rx+0.5*mx)<=w+0.5*abs(mx)+0.00000001){
        ry=yi-pys[j];my=tyi-mys[j];h=(height+tall[j])*0.5;
        if(abs(ry+0.5*my)<=h+0.5*abs(my)+0.00000001){
            extra=0;nx=0;ny=0;
            ${topAndBottom(true)}
            ${sideFaces}
        }
    }`;
const discs = `
rad=(width+otherw)*0.5;
k=mx*mx+my*my; dist=rx*rx+ry*ry; m=0-rx*mx-ry*my;
if(dist<=rad*rad){
    best=0; rlen=root(dist); extra=rad-rlen;
    nx=0; ny=1;
    if(rlen>0){nx=rx/rlen; ny=ry/rlen;}
}else{
    z=m*m-k*(dist-rad*rad);
    if(m>0 && z>=0){
        best=(dist-rad*rad)/(m+root(z));
        nx=(rx+mx*best)/rad; ny=(ry+my*best)/rad;
    }
}
`;
// 비균일 확대된 원은 역변환한 단위원에서 풀고 법선만 역전치로 되돌린다.
const oval = `
px=(rx*cb-ry*sb)/otherw;py=(rx*sb+ry*cb)/otherh;
ux=(mx*cb-my*sb)/otherw;uy=(mx*sb+my*cb)/otherh;
gap=px*px+py*py-0.25;
if(gap<=0){best=0;}else{
    m=0-px*ux-py*uy;
    disc=m*m-gap*(ux*ux+uy*uy);
    if(m>0 && disc>=0){best=gap/(m+root(disc));}
}
if(best<=1){
    tx=(px+ux*best)/otherw;ty=(py+uy*best)/otherh;
    norm=root(tx*tx+ty*ty);
    if(norm>0){nx=(tx*cb+ty*sb)/norm;ny=(ty*cb-tx*sb)/norm;}
    else{nx=sb;ny=cb;}
}`;
// 이탈 중인 첫 면은 뒤의 충돌을 없애지 않는다. 다른 충돌이 없을 때만 그 면을 조회 결과로 쓴다.
const shapes = `
depart=0;
if(frame==2 && otherf==2){
    ${rotatedBoxes}
}else{
    if((frame==3 && width==height && otherf==2) || (otherf==3 && otherw==otherh && frame==2)){
        ${circleBox}
    }else{
        if((frame==3 && otherf!=3) || (frame!=3 && otherf==3)){
            ${ellipsePolygon(walk, contains)}
        }else{
            if(frame==3){${ovals}}else{
                if(cell(book,cell(catalog,frame,1),11)==1 && cell(book,cell(catalog,otherf,1),11)==1){
                    ${convex}
                }else{${corridor}}
            }
        }
    }
}
if(depart==1 && best>1){best=0;nx=awayx;ny=awayy;extra=0;}`;
export function intersection(ray, distanceOnly = false) {
    return `
    best=2; extra=0; nx=0; ny=0;
    pass=0;
    ${ray ? 'if(otherf<0){pass=1;otherf=0-otherf;}' : 'otherw=wide[j]; otherh=tall[j];if(figure[j]<0){pass=1;}'}
    if(otherw>0 && otherh>0){
        cb=cos(${ray ? 'yaw' : 'turn[j]'});sb=sin(${ray ? 'yaw' : 'turn[j]'});
        if(${ray ? '' : 'frame==2 && sa==0 && ca==1 && '}otherf==2 && sb==0 && cb==1){
            ${boxes(ray)}
        }else{
            if(${ray ? '' : 'frame==3 && width==height && '}otherf==3 && otherw==otherh){
                ${discs}
            }else{
                ${ray ? 'if(otherf==3){' + oval + '}else{' + beam(distanceOnly) + '}' : shapes}
            }
            if(best<=1 && (pass==1 || selfpass==1)){
                if((pass==1 && nx*sb+ny*cb<=0.5) || (selfpass==1 && nx*sa+ny*ca>=-0.5)
                    || nx*mx+ny*my>0.0000000001){best=2;}
            }
        }
    }`;
}
