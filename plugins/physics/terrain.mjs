import { movingDirect } from './passive.mjs';
import { storeSide, rows } from './records.mjs';

// 상자 바닥에서 가장 먼저 닿는 점은 경사 쪽 모서리 또는 폭 안의 봉우리다.
export const ridge = `
if(known==0){
    xlo=(footx-halfw)/fw;xhi=(footx+halfw)/fw;
    dx=travelx/fw;
    left=xlo;right=xhi+dx;if(dx<0){left=xlo+dx;right=xhi;}
    bin=floor((left-cell(catalog,flat,4))*cell(catalog,flat,5));
    if(bin>=0 && bin<cell(catalog,flat,7)){
        r=abs(cell(sky,cell(catalog,flat,3)+bin,1));
        if(r>1){if(left>cell(sky,r,1)+0.000000000001 && right<cell(sky,r,2)-0.000000000001){
            known=1;
            py=(footy-halfh)/fh;dy=travely/fh;
            high=left;
            while(known==1 && high<=right){
                low=cell(sky,r,3);high=cell(sky,r,4);
                if(high>=left){
                    slope=cell(sky,r,7);top=cell(sky,r,6);
                    px=xlo;if(slope>0){px=xhi;}
                    if(xlo<=high && xhi>=low){
                        ix=px;if(ix>high){ix=high;}else{if(ix<low){ix=low;}}
                        gap=py-top-(ix-high)*slope;
                        if(gap< -0.00000000001){known=0;}
                    }
                    ex=cell(sky,r,9);ey=cell(sky,r,10);
                    cross=dy*ex-dx*ey;
                    ix=px-high;iy=py-top;
                    start=ix*ey-iy*ex;
                    if(cross>0.000000000001 && start>=-0.000000001 && start<=cross && start<=cross*best){
                        along=ix*dy-iy*dx;
                        if(along>=-0.000000001 && along<=cross+0.000000001){
                            tx=ey*fh;ty=0-ex*fw;norm=root(tx*tx+ty*ty);
                            best=start/cross;nx=up*tx/norm;ny=up*ty/norm;
                        }
                    }else if(depart==0 && abs(start)<=0.000000000001 && px>=low && px<=high){
                        tx=ey*fh;ty=0-ex*fw;norm=root(tx*tx+ty*ty);
                        depart=1;awayx=up*tx/norm;awayy=up*ty/norm;
                    }
                    if(cell(sky,r,8)>0 && high<=right){
                        if(dy<0 && iy>=-0.000000000001 && iy+dy<=0){
                            t=(0-iy)/dy;
                            if(t<best && high>=xlo+dx*t && high<=xhi+dx*t){best=t;nx=0;ny=up;}
                        }else if(abs(iy)<=0.000000000001 && high>=xlo && high<=xhi){
                            depart=1;awayx=0;awayy=up;
                        }
                    }
                }
                r=r+1;
            }
            if(known==0){best=2;nx=0;ny=0;depart=0;}
        }}
    }
}`;
// 회전 상자가 지나가는 구간에서 지형 윗면의 기울기가 증가하면 각 면의 바깥쪽에 상자 전체가 있어야 한다.
// 위쪽 윤곽이 두 직선의 최댓값이므로 첫 접촉은 두 지지점 중 먼저 닿는 쪽이다.

const firstSupport = `
if(segments==1 && high<=right){
    atfirst=0;
    if(abs(start)<=0.000000000001 && abs(start*fh)<(0-ex)*0.00000001){
        atfirst=1;rawx=tx;rawy=ty;
    }
}`;

// 두 경사면이 같은 시점에 실제 상자를 받칠 때만 대표 방향 밖의 법선도 보관한다.
export const secondSupport = `
if(known==1 && segments==2 && atfirst==1 && abs(start)<=0.000000000001 &&
   abs(start*fh)<(0-ex)*0.00000001 && (best<=0.0000000001 || (best>1 && depart==1))){
    leftside=0;rightside=0;
    if(rawx>rawy){leftside=1;}else if(rawx<0-rawy){leftside=0-1;}
    if(tx>ty){rightside=1;}else if(tx<0-ty){rightside=0-1;}
    if(leftside!=rightside){
        shift=up*nx;rise=up*ny;
        if(best>1){shift=up*awayx;rise=up*awayy;}
        chosen=0;
        if(shift>rise){chosen=1;}else if(shift<0-rise){chosen=0-1;}
        if(chosen==leftside){rawx=tx;rawy=ty;}
        lengthside=root(rawx*rawx+rawy*rawy);
        secondx=up*rawx/lengthside;secondy=up*rawy/lengthside;
        ${storeSide}
    }
}`;

const supportDistance = `
    ax=tx*ac-ty*as;ay=tx*as+ty*ac;
    cornerx=halfw;cornery=halfh;
    if(ax>0){cornerx=0-halfw;}
    if(ay>0){cornery=0-halfh;}
    px=(footx+cornerx*ac+cornery*as)/fw;
    py=(footy+cornery*ac-cornerx*as)/fh;
    start=(px-high)*ey-(py-top)*ex;
    // 면과 나란한 변은 양 끝점 모두 원래 꼭짓점 계산 순서로 평가한다.
    if(abs(ax)+abs(ay)>0){
        if(abs(ax)<=abs(ay)*0.0000000001 || abs(ay)<=abs(ax)*0.0000000001){
            if(abs(ax)<abs(ay)){cornerx=0-cornerx;}else{cornery=0-cornery;}
            altx=(footx+cornerx*ac+cornery*as)/fw;
            alty=(footy+cornery*ac-cornerx*as)/fh;
            alt=(altx-high)*ey-(alty-top)*ex;
            if(alt<start){start=alt;}
        }
    }`;
const projected = (pairOnly) => `
    tx=ey*fh;ty=0-ex*fw;
    ${supportDistance}
    ${firstSupport}
    cross=dy*ex-dx*ey;
    // 정규화된 외적과 실제 수직 간격이 모두 작은 경우에만 경계의 반올림으로 본다.
    if(start< -0.000000000001 || start*fh<ex*0.000000001){
        known=0;
        // 이동 구간과 밀어낸 위치가 모두 한 면 안에 있으면 그 면에 수직으로만 겹침을 푼다.
        if(${pairOnly ? 'seen==0' : 'round==1'} && segments==1 && ex<0 &&
           left>low+0.0000000001 && right<high-0.0000000001){
            norm=root(tx*tx+ty*ty);
            depth=(0-start)*fw*fh/norm;
            if(depth>0 && depth<halfw && depth<halfh &&
               (left-low)*fw>depth+0.00000001 && (high-right)*fw>depth+0.00000001){
                known=1;best=0;extra=depth;nx=up*tx/norm;ny=up*ty/norm;
            }
        }
    }
    else if(cross>0.000000000001 && start<=cross){
        if(start<=cross*best){
            t=start/cross;
            if(t>0.0000000001 && abs(t-best)<0.0000000001){known=0;}
            else{
                norm=root(tx*tx+ty*ty);
                best=t;nx=up*tx/norm;ny=up*ty/norm;
            }
        }
    }else if(depart==0 && start<=0.000000000001){
        if(start*fh>0-ex*0.000000001){known=0;}
        else{
            norm=root(tx*tx+ty*ty);
            depart=1;awayx=up*tx/norm;awayy=up*ty/norm;
        }
    }`;

export const tiltedRidge = (pairOnly) => `
    if(fw>=0.01 && fh>=0.01 && halfw>=0.01 && halfh>=0.01 &&
       abs(footx)+abs(footy)+abs(travelx)+abs(travely)+fw+fh+halfw+halfh<1000000){
        dx=travelx/fw;dy=travely/fh;
        left=(footx-radius)/fw;right=(footx+radius)/fw;
        if(dx<0){left=left+dx;}else{right=right+dx;}
        bin=floor((left-cell(catalog,flat,4))*cell(catalog,flat,5));
        if(bin>=0 && bin<cell(catalog,flat,7)){
            r=abs(cell(sky,cell(catalog,flat,3)+bin,1));
            if(r>1 && left>cell(sky,r,1)+0.0000000001 && right<cell(sky,r,2)-0.0000000001){
                known=1;high=left;segments=0;skipped=0;
                lastslope=0;prevend=0;prevheight=0;
                while(known==1 && high<=right){
                    low=cell(sky,r,3);high=cell(sky,r,4);
                    if(high<left){
                        skipped=skipped+1;
                        if(skipped>5){known=0;}
                    }else{
                        segments=segments+1;slope=cell(sky,r,7);
                        if(segments>2 || high-low<0.000001 || cell(sky,r,11)<=0){known=0;}
                        else{
                            if(segments==1){if(low>left){known=0;}}
                            else if(slope<lastslope || low!=prevend || cell(sky,r,5)!=prevheight){known=0;}
                            top=cell(sky,r,6);ex=cell(sky,r,9);ey=cell(sky,r,10);
                            if(known==1){${projected(pairOnly)}}
                            lastslope=slope;prevend=high;prevheight=top;
                        }
                    }
                    r=r+1;
                }
                if(best<0){best=0;}
            }
        }
    }`;

// 고정 경사면 하나와 상자 하나만 있으면 첫 접촉과 나머지 접선 이동을 바로 합친다.
// 짧은 경로에서 판정할 수 있는 구간을 벗어나면 원래 상태로 전체 검사를 한다.
export const slide = `
if(cursor[2]==2 && (pair==7 || pair==10 || ((pair==8 || pair==4) && cursor[25]==0))){
    i=1;if(figure[1]>3){i=2;}
    j=3-i;flat=figure[j];
    if(flat>3 && figure[i]==2 && masses[i]>0 && masses[j]==0 && turn[j]==0 &&
       mxs[j]==0 && mys[j]==0 && cell(book,cell(catalog,flat,1),11)==0){
        halfw=wide[i]*0.5;halfh=tall[i]*0.5;fw=wide[j];fh=tall[j];
        sx=pxs[i];sy=pys[i];travelx=mxs[i];travely=mys[i];
        valid=1;again=1;up=1;seen=0;firstx=0;firsty=0;oldnx=0;oldny=0;
        vx=speedx[i];vy=speedy[i];tilted=0;
        basevx=speedx[j];basevy=speedy[j];elastic=0;
        if(pair==8 || pair==4){
            ac=cos(turn[i]);as=sin(turn[i]);
            if(as==0 && ac==1){
                if(turn[i]==0 || rebound[i]!=0 || rebound[j]!=0){again=0;valid=0;}
            }else{
                tilted=1;radius=abs(ac)*halfw+abs(as)*halfh;
                elastic=rebound[i];if(rebound[j]>elastic){elastic=rebound[j];}
            }
        }
        if(tilted==0 && (basevx!=0 || basevy!=0)){again=0;valid=0;}
        while(again==1){
            footx=sx-pxs[j];footy=sy-pys[j];
            known=0;best=2;depart=0;
            if(tilted==1){
                extra=0;
                ${tiltedRidge(true)}
                if(seen==0){${secondSupport}}
            }else{${ridge}}
            again=0;
            if(known==0){valid=0;}
            else if(best<=1 || depart==1){
                if(best>1){best=0;nx=awayx;ny=awayy;}
                if(tilted==1 && extra>0.00000001){sx=sx+nx*extra;sy=sy+ny*extra;}
                closing=0-travelx*nx-travely*ny;
                if(seen==0){firstx=nx;firsty=ny;}
                seen=seen+1;
                if(best<=0.0000000001 || closing>0.0000000001){
                    speed=nx*(basevx-vx)+ny*(basevy-vy);
                    bounced=0;
                    if(speed>0 && elastic>0){bounced=1;speed=speed+elastic*speed;}
                    if(closing>0.0000000001){
                        if(best>0){
                            stepx=best*travelx;stepy=best*travely;
                            sx=sx+stepx;sy=sy+stepy;
                            travelx=travelx-stepx;travely=travely-stepy;
                            closing=0-travelx*nx-travely*ny;
                        }
                        if(closing>0.0000000001){
                            travelx=travelx+nx*closing;travely=travely+ny*closing;
                            if(seen>1 && best<=0.0000000001 && bounced==0){
                                dot=nx*oldnx+ny*oldny;
                                pinch=0-travelx*oldnx-travely*oldny;
                                if(dot<0 && pinch>0 && abs(pinch+dot*closing)<=0.0000000001){
                                    travelx=0;travely=0;
                                    if(speed>0.0000000001 && abs(oldnx*(vx-basevx)+oldny*(vy-basevy))<=0.0000000001){
                                        vx=basevx;vy=basevy;speed=0;
                                    }
                                }
                            }
                            oldnx=nx;oldny=ny;
                            if(abs(travelx)+abs(travely)>0.0000000001){
                                if(seen<4){again=1;}else{valid=0;}
                                // 접선 이동의 종점까지 상자 폭이 같은 면 안에 있으면 추가 교점이 없다.
                                if(tilted==1 && segments==1 && abs(travelx*nx+travely*ny)<=0.0000000001){
                                    endx=sx-pxs[j]+travelx;
                                    if(endx-radius>low*fw+0.00000001 && endx+radius<high*fw-0.00000001){
                                        again=0;
                                    }
                                }
                            }
                        }
                    }
                    if(speed>0.0000000001){vx=vx+nx*speed;vy=vy+ny*speed;}
                }
            }
        }
        if(valid==1){
            done=1;pxs[i]=sx+travelx;pys[i]=sy+travely;mxs[i]=0;mys[i]=0;
            pending[1]=0;pending[2]=0;
            if(seen>0){
                nx=firstx;ny=firsty;speedx[i]=vx;speedy[i]=vy;
                pad="0000";spanid=4;tally=0;
                if(size(who[1])>spanid){pad=who[1];spanid=size(pad);}
                if(size(who[2])>spanid){pad=who[2];spanid=size(pad);}
                cursor[4]=61+spanid;cursor[5]=0;
                ${movingDirect}
                cursor[3]=tally;
            }
        }
    }
}`;

// 같은 평면에 닿는 상자라도 충격 이후에 서로 만날 수 있으면 전체 탐색이 필요하다.
// 모든 쌍의 이동 범위와 도달 시각을 먼저 확인하고 통과한 뒤에만 위치를 쓴다.
const deckFace = `
if(flat==2 && angle==0){
    nx=0;ny=1;radius=halfw;
    low=0-fw*0.5;high=fw*0.5;span=halfh+fh*0.5;valid=1;
}else if(flat>3 && angle!=0){
    ac=cos(angle);as=sin(angle);
    radius=abs(ac)*halfw+abs(as)*halfh;
    origin=cell(catalog,flat,4);unit=cell(catalog,flat,5);bins=cell(catalog,flat,7);
    bin=floor(((pxs[begin]-cx)/fw-origin)*unit);
    if(bin>=0 && bin<bins && as!=0 && cell(book,cell(catalog,flat,1),11)==0){
        r=abs(cell(sky,cell(catalog,flat,3)+bin,1));
        if(r>1){
            low=cell(sky,r,3);high=cell(sky,r,4);
            if(high-low>=0.000001 && cell(sky,r,11)>0 &&
               low>=cell(sky,r,1) && high<=cell(sky,r,2)){
                top=cell(sky,r,6);ex=cell(sky,r,9);ey=cell(sky,r,10);
                tx=ey*fh;ty=0-ex*fw;norm=root(tx*tx+ty*ty);
                if(abs(tx)>0.00000001 && ty>0.00000001){
                    nx=tx/norm;ny=ty/norm;valid=1;
                }
            }
        }
    }
}`;
const deckTime = `
    t=2;
    if(flat==2){
        if(footx-reach<=low || footx+reach>=high || footy<span-0.000000001){valid=0;}
        else if(footy<=span){
            if(travely< -0.0000000001){t=0;}else{valid=0;}
        }else if(footy+travely<=span){
            if(travely< -0.0000000001){
                t=(span-footy)/travely;
                if(t>1){valid=0;}
            }else{valid=0;}
        }
    }else{
        if((footx-reach)/fw<=low+0.0000000001 || (footx+reach)/fw>=high-0.0000000001){valid=0;}
        else{
            dx=travelx/fw;dy=travely/fh;
            left=(footx-radius)/fw;if(dx<0){left=left+dx;}
            bin=floor((left-origin)*unit);
            if(bin<0 || bin>=bins){valid=0;}
            else if(abs(cell(sky,cell(catalog,flat,3)+bin,1))!=r){valid=0;}
            ${supportDistance}
            cross=dy*ex-dx*ey;
            if(start< -0.000000000001 || start*fh<ex*0.000000001){valid=0;}
            else if(cross>0.000000000001 && start<=cross && closing>0.0000000001){
                t=start/cross;
                if(t<0){t=0;}
            }else if(start<=0.000000000001 || (cross>0.000000000001 && start<=cross)){valid=0;}
        }
    }
    if(t<limit){limit=t;}
    if(t>latest){latest=t;}
    if(latest-limit>0.0000000001){valid=0;}`;
const deckMove = `
    ${movingDirect}
    if(flat==2){support[i]=join(support[i],"u");}
    travelx=mxs[i];travely=mys[i];
    if(limit>0){
        stepx=limit*travelx;stepy=limit*travely;
        if(travelx!=0){pxs[i]=pxs[i]+stepx;}
        if(travely!=0){pys[i]=pys[i]+stepy;}
        travelx=travelx-stepx;travely=travely-stepy;
    }
    if(flat==2){
        if(travely<0){travely=0;changed=1;}
        if(speedy[i]< -0.0000000001){speedy[i]=0;}
    }else{
        relative=0-nx*travelx-ny*travely;
        if(relative>0.0000000001){
            travelx=travelx+nx*relative;travely=travely+ny*relative;changed=1;
        }
        speed=0-nx*speedx[i]-ny*speedy[i];
        if(speed>0.0000000001){
            speedx[i]=speedx[i]+nx*speed;speedy[i]=speedy[i]+ny*speed;
        }
    }
    if(abs(travelx)+abs(travely)>0.0000000001){remaining=1;}
    mxs[i]=travelx;mys[i]=travely;`;
export const separateRow = (advance) => `
if(again==1 && total>2 && total<=${rows + 1} && passive==0 && assisting==0 && cursor[25]==0){
    j=total;begin=1;finish=total-1;
    if(masses[1]==0){j=1;begin=2;finish=total;}
    if(masses[j]==0 && turn[j]==0 && mxs[j]==0 && mys[j]==0 &&
       speedx[j]==0 && speedy[j]==0 && rebound[j]==0 && support[j]==0 &&
       figure[begin]==2 && masses[begin]>0 && masses[finish]>0){
        flat=figure[j];cx=pxs[j];cy=pys[j];fw=wide[j];fh=tall[j];
        angle=turn[begin];w=wide[begin];h=tall[begin];halfw=w*0.5;halfh=h*0.5;
        valid=0;
        if(fw>=0.01 && fh>=0.01 && halfw>=0.01 && halfh>=0.01){
            ${deckFace}
        }
        if(valid==1){
            ascending=1;if(pxs[finish]<pxs[begin]){ascending=-1;}
            limit=2;latest=0;i=begin;edge=0;
            while(valid==1 && i<=finish){
                if(figure[i]!=2 || masses[i]<=0 || turn[i]!=angle || wide[i]!=w || tall[i]!=h ||
                   support[i]!=0 || rebound[i]!=0){valid=0;}
                else{
                    footx=pxs[i]-cx;footy=pys[i]-cy;
                    travelx=mxs[i];travely=mys[i];
                    closing=0-travelx*nx-travely*ny;
                    // 법선 성분을 지운 뒤의 가로 이동까지 포함한다. 속도나 좌표가 너무 크면 원래 경계를 쓴다.
                    reach=radius+abs(travelx)+0.0000001;
                    if(closing>0){reach=reach+abs(nx)*closing;}
                    center=footx*ascending;
                    if(i>begin && center-reach<=edge){valid=0;}
                    else if(abs(footx)+abs(footy)+abs(travelx)+abs(travely)+fw+fh+halfw+halfh>=1000000 ||
                        abs(travelx)+abs(travely)+abs(speedx[i])+abs(speedy[i])>=10000){valid=0;}
                    else{
                        edge=center+reach;
                        ${deckTime}
                    }
                }
                i=i+1;
            }
            if(valid==1){
                again=0;cursor[4]=61+spanid;changed=0;remaining=0;
                if(limit<=1){
                    i=begin;
                    while(i<=finish){
                        ${deckMove}
                        i=i+1;
                    }
                }
                if(changed==0 || remaining==1){limit=1;${advance}}
            }
        }
    }
}`;
