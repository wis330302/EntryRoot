import { surroundings } from './surroundings.mjs';
import { column } from './column.mjs';
import { separateRow } from './terrain.mjs';
import { selfRange, otherRange, crosses } from './extent.mjs';
import { correct } from './support.mjs';
import { direct, movingDirect, preparePassive, run, cutoff, still } from './passive.mjs';
import { straight } from './straight.mjs';
import { measureBand, narrowBand, updateBand } from './band.mjs';
import { intersection, solidPair } from './intersection.mjs';
import { balance } from './overlap-groups.mjs';
import { settleAxes } from './axis-impulses.mjs';
import { rows, enqueue, dequeue, remember, release } from './records.mjs';

// 이동 구간을 가장 먼저 막는 면까지만 채택한다. 트리거의 교점도 같은 범위로 자른다.
const consider = `
if(best<=1.0000000001){
    if(best<0){best=0;}
    if(best>1){best=1;}
    if(passive==0){
        passive=-1;
        if(ma<0 || masses[j]<0){
            passive=2;k=1;
            while(k<=total){
                if(masses[k]>0){
                    passive=-1;
                    if(total>=8){
                        passive=2;barrier=k;k=1;
                        while(k<=total){
                            if(k!=barrier && masses[k]>=0 && figure[k]!=0){passive=-1;k=total;}
                            k=k+1;
                        }
                    }
                    k=total;
                }
                k=k+1;
            }
        }
    }
    if(passive==2){${movingDirect}}else{if(best<=limit+0.0000000001){
        targetv=-1;
        if(ma>=0 && masses[j]>=0 && ma+masses[j]>0){
            closing=0-nx*mx-ny*my;
            if(best<=0.0000000001 || closing>0.0000000001){
                targetv=0;
                approach=nx*(speedx[j]-speedx[i])+ny*(speedy[j]-speedy[i]);
                if(approach>0){
                    elastic=rebound[i];
                    if(cursor[25]>0 && (masses[i]==0 || masses[j]==0)){
                        if(masses[i]==0){elastic=rebound[j];}
                    }else{if(rebound[j]>elastic){elastic=rebound[j];}}
                    targetv=elastic*approach;
                    if(targetv<0){targetv=0;}
                }
                if(closing>0.0000000001 || (extra>0.00000001 && (sweeping==0 || ma==0 || masses[j]==0))){
                    if(best<limit){limit=best;}
                }
            }
        }
        ${enqueue}
    }}
}`;
const storeEvent = `
if(assisting==1 && round>1){
    if(find(support[i],join("/",10000+j))>0 || find(support[j],join("/",10000+i))>0){best=2;}
}
if(passive==1){${direct}}else{${consider}}`;
const search = `
limit=1;events=0;endrun=0;prelogged=0;
if(round>1){
    lastpeer=total;
    if(band!=0){${updateBand}}
}
i=1;
while(i<outerend){
    frame=figure[i];
    if(frame!=0){
        xi=pxs[i];yi=pys[i];
        ${narrowBand}
        if(i<lastpeer){
            width=wide[i];height=tall[i];ma=masses[i];
            sa=sin(turn[i]);ca=cos(turn[i]);selfpass=0;
            if(frame<0){frame=0-frame;selfpass=1;}
            txi=mxs[i];tyi=mys[i];
            ${selfRange}
            j=i+1;
            fixedrow=0;quiet=0;
            if(total>=8 && round==1 && frame==2 && turn[i]==0 && selfpass==0 &&
               (passive==1 || ma<=0)){fixedrow=1;${run}}
            movingend=boxend;if(fixedrow==1){movingend=0;}
            while(j<=lastpeer){
                if(j<=movingend){
                    best=2;
                    ${solidPair}
                    if(best<=1.0000000001){${storeEvent}}
                }else{
                    if(figure[j]!=0){
                        rx=xi-pxs[j];
                        if(fixedrow==1){
                            quiet=0;
                            if(figure[j]==2 && turn[j]==0 &&
                               (passive==1 || (masses[j]<=0 && ((mxs[j]==txi && mys[j]==tyi) ||
                                (abs(rx)*2<width+wide[j] && abs(yi-pys[j])*2<height+tall[j]))))){quiet=1;}
                        }
                        if(quiet==1){
                            ${still}
                        }else{
                            mx=txi-mxs[j];otherf=abs(figure[j]);
                            ${otherRange}
                            if(${crosses('rx', 'mx', 'halfx+peerx')}){
                                ry=yi-pys[j];my=tyi-mys[j];
                                if(${crosses('ry', 'my', 'halfy+peery')}){
                                    ${intersection(false)}
                                    ${storeEvent}
                                }
                            }
                        }
                    }
                }
                if(passive==1 && total>=8){${cutoff}}
                j=j+1;
            }
        }
    }
    i=i+1;
}`;
// 남은 구간을 모두 진행하면 이동량을 다시 곱하고 빼지 않아도 된다.
const advance = `
if(limit==1){
    i=1;
    while(i<=total){
        if(mxs[i]!=0){pxs[i]=pxs[i]+mxs[i];mxs[i]=0;}
        if(mys[i]!=0){pys[i]=pys[i]+mys[i];mys[i]=0;}
        i=i+1;
    }
}else if(limit>0){
    i=1;
    while(i<=total){
        if(mxs[i]!=0){stepx=limit*mxs[i];pxs[i]=pxs[i]+stepx;mxs[i]=mxs[i]-stepx;}
        if(mys[i]!=0){stepy=limit*mys[i];pys[i]=pys[i]+stepy;mys[i]=mys[i]-stepy;}
        i=i+1;
    }
}`;

// 턱 위 빈 공간과 남은 이동을 동시에 검사한다. 다른 물체가 차지할 수 있는 공간은 비우지 않는다.
const assist = `
climb=0;
if((ma==0 || mb==0) && figure[i]==2 && figure[j]==2 && turn[i]==0 && turn[j]==0){
    mover=i;fixed=j;sign=1;
    if(ma==0){mover=j;fixed=i;sign=-1;}
    settings=support[mover];
    if(size(settings)>50){
        ax=pxs[mover];ay=pys[mover];
        hopx=0;hopy=0;
        if(nx!=0){
            rise=(tall[mover]+tall[fixed])*0.5-(ay-pys[fixed]);
            if(rise>0 && rise<=parseFloat(cut(settings,2,26))){hopy=rise;climb=1;}
        }
        if(sign*ny<0){
            delta=ax-pxs[fixed];rise=(wide[mover]+wide[fixed])*0.5-abs(delta);
            if(rise>0 && rise<=parseFloat(cut(settings,27,51))){
                hopx=rise;if(delta<0){hopx=0-rise;}climb=1;
            }
        }
        k=1;
        while(climb==1 && k<=total){
            if(k!=mover && k!=fixed && figure[k]>0 && masses[k]>=0){
                ux=wide[k];uy=tall[k];
                if(turn[k]!=0 || figure[k]!=2){ux=wide[k]+tall[k];uy=ux;}
                if(abs(ax-pxs[k])<(wide[mover]+ux)*0.5+abs(hopx)+abs(mxs[mover]-mxs[k]) &&
                   abs(ay-pys[k])<(tall[mover]+uy)*0.5+abs(hopy)+abs(mys[mover]-mys[k])){
                    climb=0;
                }
            }
            k=k+1;
        }
        if(climb==1){
            pxs[mover]=ax+hopx;pys[mover]=ay+hopy;changed=1;
            support[mover]=join(settings,join("/",10000+fixed));
        }
    }
}`;

const floorLimit = `
if(ny!=0 && axial==1 && ma>0 && mb>0 && total>2){
    lowerbody=j;blockedbody=freea;drop=rest*extra;
    if(ny<0){lowerbody=i;blockedbody=freeb;drop=share*extra;}
    if(drop>0 && figure[lowerbody]==2 && turn[lowerbody]==0){
        edgey=pys[lowerbody]-tall[lowerbody]*0.5;
        spare=drop;k=1;
        while(k<=total){
            if(figure[k]==-2 && masses[k]==0 && turn[k]==0 && mys[k]==0 &&
               abs(pxs[lowerbody]-pxs[k])*2<wide[lowerbody]+wide[k]){
                fromtop=edgey-pys[k]-tall[k]*0.5;
                if(fromtop>=-0.00000001 && fromtop<spare){spare=fromtop;}
            }
            k=k+1;
        }
        if(spare<drop){
            if(spare<0){spare=0;}
            if(blockedbody==0){extra=spare;cursor[8]=2;}
            else{
                if(ny>0){rest=spare/extra;share=1-rest;}
                else{share=spare/extra;rest=1-share;}
            }
        }
    }
}`;

const response = `
ma=masses[i];mb=masses[j];
climb=0;
if(passno==1 && assisting==1){${assist}}
if(climb==0){
    if(nx==0){
        relative=ny*(mys[j]-mys[i]);speed=ny*(speedy[j]-speedy[i])+targetv;
    }else if(ny==0){
        relative=nx*(mxs[j]-mxs[i]);speed=nx*(speedx[j]-speedx[i])+targetv;
    }else{
        relative=nx*(mxs[j]-mxs[i])+ny*(mys[j]-mys[i]);
        speed=nx*(speedx[j]-speedx[i])+ny*(speedy[j]-speedy[i])+targetv;
    }
    freea=ma;freeb=mb;
    if(axial==1 && total>2){
        pos="u";neg="d";
        if(abs(nx)>0.5){pos="r";neg="l";}
        if(nx+ny<0){token=pos;pos=neg;neg=token;}
        if(find(support[i],neg)>0){freea=0;}
        if(find(support[j],pos)>0){freeb=0;}
        if(relative>=-0.0000000001){
            if(freea==0 && mb>0 && find(support[j],neg)==0){support[j]=join(support[j],neg);}
            if(freeb==0 && ma>0 && find(support[i],pos)==0){support[i]=join(support[i],pos);}
        }
    }
    if(passno==1){
        if((ma>0 && mb>0) || axial==0){linked=1;}
        if(sweeping==1 && extra>0.00000001 && ma>0 && mb>0){
            if(axial==0 || figure[i]!=2 || figure[j]!=2 || turn[i]!=0 || turn[j]!=0){extra=0;}
            else if(nx==0){
                if(abs(pxs[i]-pxs[j])*2>=wide[i]+wide[j]){extra=0;}
            }else{if(abs(pys[i]-pys[j])*2>=tall[i]+tall[j]){extra=0;}}
        }
        ${correct}
    }
    if(freea+freeb>0 && (relative>0 || speed>0.0000000001 || (passno==1 && extra>0.00000001))){
        share=0;
        if(freea>0){share=1;if(freeb>0){share=freeb/(freea+freeb);}}
        rest=1-share;
        if(extra>0.00000001 && passno==1){
            reservea=share;reserveb=rest;
            ${floorLimit}
            if(share>0){pxs[i]=pxs[i]+nx*extra*share;pys[i]=pys[i]+ny*extra*share;}
            if(rest>0){pxs[j]=pxs[j]-nx*extra*rest;pys[j]=pys[j]-ny*extra*rest;}
            share=reservea;rest=reserveb;changed=1;recheck=1;
            if(abs(figure[i])>3 || abs(figure[j])>3){
                oldi=i;oldj=j;priorround=0-round;
            }
        }
        // 축과 나란한 고정 면에서는 작은 잔여 변위도 막아야 다음 접촉이 옆면으로 바뀌지 않는다.
        if(relative>0 && (relative>0.0000000001 || (axial==1 && (ma==0 || mb==0)))){
            if(share>0){mxs[i]=mxs[i]+nx*relative*share;mys[i]=mys[i]+ny*relative*share;}
            if(rest>0){mxs[j]=mxs[j]-nx*relative*rest;mys[j]=mys[j]-ny*relative*rest;}
            changed=1;adjust=1;
            if(passno==1 && (abs(figure[i])>3 || abs(figure[j])>3)){
                if(abs(figure[i])==3 || abs(figure[j])==3){curved=1;}
                if(extra<=0.00000001){
                    if(oldi==i && oldj==j && abs(priorround)+1==round){curved=1;}
                    // 오목한 꼭짓점에서 한 면을 따라가다 다른 면의 반응이 다시 첫 면을 향하면 두 접선 방향 모두 막힌다.
                    if(targetv==0 && oldi==i && oldj==j && priorround+1==round && best<=0.0000000001 &&
                       oldnx*nx+oldny*ny<0 && oldnx*(mxs[j]-mxs[i])+oldny*(mys[j]-mys[i])>0 &&
                       abs(oldnx*(mxs[j]-mxs[i])+oldny*(mys[j]-mys[i])+(oldnx*nx+oldny*ny)*relative)<=0.0000000001){
                        if(share==1){mxs[i]=mxs[j];mys[i]=mys[j];}
                        if(rest==1){mxs[j]=mxs[i];mys[j]=mys[i];}
                        if(share>0 && rest>0){
                            mxs[i]=mxs[i]+(mxs[j]-mxs[i])*share;mys[i]=mys[i]+(mys[j]-mys[i])*share;
                            mxs[j]=mxs[i];mys[j]=mys[i];
                        }
                        if(speed>0.0000000001 && abs(oldnx*(speedx[j]-speedx[i])+oldny*(speedy[j]-speedy[i]))<=0.0000000001){
                            if(share==1){speedx[i]=speedx[j];speedy[i]=speedy[j];speed=0;}
                            if(rest==1){speedx[j]=speedx[i];speedy[j]=speedy[i];speed=0;}
                            if(share>0 && rest>0){
                                speedx[i]=speedx[i]+(speedx[j]-speedx[i])*share;speedy[i]=speedy[i]+(speedy[j]-speedy[i])*share;
                                speedx[j]=speedx[i];speedy[j]=speedy[i];speed=0;
                            }
                        }
                    }
                    oldi=i;oldj=j;oldnx=nx;oldny=ny;priorround=round;
                }
            }
        }
        if(speed>0.0000000001){
            if(share>0){speedx[i]=speedx[i]+nx*speed*share;speedy[i]=speedy[i]+ny*speed*share;}
            if(rest>0){speedx[j]=speedx[j]-nx*speed*rest;speedy[j]=speedy[j]-ny*speed*rest;}
            adjust=1;
        }
    }
}`;

// 같은 위치와 속도로 태어난 같은 크기의 상자는 등록 순서 양쪽에서 반 너비씩 밀린다.
// 다음 틱에도 줄이 유지되면 맞닿을 수 있는 이웃만 읽는다.
const siblings = `
if(boxend==total && total>2 && assisting==0 && masses[1]>0 && masses[total]>0 && who[1]==who[2]){
    cx=pxs[1];cy=pys[1];w=wide[1];h=tall[1];
    side=0;unitspan=h;
    if(w<h-0.0000000001){side=1;unitspan=w;}
    if(unitspan>0.0000001 && abs(cx)+abs(cy)<10000000){
        stacked=0;valid=1;
        if(cx==pxs[2] && cy==pys[2]){stacked=1;}
        dx=mxs[1];dy=mys[1];vx=speedx[1];vy=speedy[1];
        name=who[1];label=join("@",name);weight=masses[1];
        i=2;prior=cy;if(side==1){prior=cx;}
        while(i<=total && valid==1){
            if(masses[i]!=weight || wide[i]!=w || tall[i]!=h || mxs[i]!=dx || mys[i]!=dy ||
               speedx[i]!=vx || speedy[i]!=vy || join("@",who[i])!=label){valid=0;}
            else if(stacked==1){
                if(pxs[i]!=cx || pys[i]!=cy){valid=0;}
            }else if(side==0){
                if(pxs[i]!=cx || prior-pys[i]<h-0.000000001){valid=0;}
                prior=pys[i];
            }else{
                if(pys[i]!=cy || prior-pxs[i]<w-0.000000001){valid=0;}
                prior=pxs[i];
            }
            i=i+1;
        }
        if(valid==1){
            stride=spanid+6;cursor[4]=stride;cursor[5]=2;
            label=join(10000+size(name),cut(join(name,pad),1,spanid));
            if(side==1){low=join("L",label);high=join("R",label);}
            else{low=join("D",label);high=join("U",label);}
            if(stacked==1){
                count=1;
                while(count<total-1){low=join(low,low);high=join(high,high);count=count+count;}
                line=join(low,high);start=count*stride+1;lengthrow=(total-1)*stride-1;
                staged=0;
                if(cursor[21]==1 && cursor[25]==0){cursor[5]=3;staged=1;}
                i=1;
                while(i<=total){
                    pending[i]=join("0",cut(line,start,start+lengthrow));start=start-stride;
                    shift=(total+1-2*i)*unitspan*0.5;
                    if(side==0){pxs[i]=cx+dx;pys[i]=cy+shift+dy;}
                    else{pxs[i]=cx+shift+dx;pys[i]=cy+dy;}
                    if(staged==0){mxs[i]=0;mys[i]=0;}
                    i=i+1;
                }
                tally=total*(total-1);
            }else{
                i=1;previous=0;
                while(i<=total){
                    item="0";
                    if(previous==1){item=join(item,low);}
                    previous=0;
                    if(i<total){
                        if(side==0){gap=pys[i]-pys[i+1];}else{gap=pxs[i]-pxs[i+1];}
                        if(gap<=unitspan){item=join(item,high);previous=1;tally=tally+2;}
                    }
                    pending[i]=item;pxs[i]=pxs[i]+dx;pys[i]=pys[i]+dy;
                    mxs[i]=0;mys[i]=0;i=i+1;
                }
            }
            again=0;
        }
    }
}`;

// 외부 물체가 바닥 하나뿐이고 폭 안쪽에서만 움직일 때, 모든 쌍 중 바닥에 닿는 행을 직접 고른다.
const singleSurface = `
direct=0;
if(side==0 && total==members+1 && monitors==0 && bottom> -10000000 && top==10000000){
    fixed=1;if(begin==1){fixed=total;}
    if(deck!=0 || abs(midx-pxs[fixed])+abs(dx)+sx*0.5<wide[fixed]*0.5-0.00000001){
        direct=1;
        touching=0;
        if(deck!=0){
            if(base<=bottom+0.00000001 || base+along<=bottom+0.00000001){touching=1;}
            if(stacked==1 && cy-source<=level+0.00000001){touching=members;}
        }else{
            z=pys[fixed];h=(sy+tall[fixed])*0.5;
            ry=midy+(begin-finish)*unitspan*0.5-z;
            if(ry<=h || (dy<0 && ry+dy<=h)){touching=1;}
            if(stacked==1 && cy-z<=h){touching=members;}
        }
        if(touching>0){
            partner=who[fixed];
            floorname=join("U",join(10000+size(partner),cut(join(partner,pad),1,spanid)));
            if(touching==1){pending[fixed]=join("0",join("D",label));}
            else{pending[fixed]=join("0",cut(join(low,low),1,stride*members));}
            tally=tally+2*touching;
            if(members>=6 && rounded==0 && deck==0 && spanid==4 && strike==0 && midy+dy==bottom && cursor[25]==0 && kind==2 && sx>=1 && sy>=1){cursor[6]=0-begin;}
        }
        i=begin;
        while(i<=finish){
            if(stacked==1){
                item=cut(line,start,start+lengthrow);start=start-stride;
            }else{
                if(i==begin){item=high;}
                else if(i==finish){item=low;}
                else{item=join(low,high);}
            }
            if(i>finish-touching){
                if(fixed==1){item=join(floorname,item);}else{item=join(item,floorname);}
            }
            pending[i]=join("0",item);
            pxs[i]=pxs[i]+dx;pys[i]=midy+(finish+begin-2*i)*unitspan*0.5+dy;
            if(stop==1){speedy[i]=vy;}
            if(staged==1){mxs[i]=dx;mys[i]=dy;}else{mxs[i]=0;mys[i]=0;}
            i=i+1;
        }
    }
}`;

// 같은 자리에서 함께 생긴 물체는 무게 중심을 보존하는 간격으로 펼친다.
// 위아래 고정 면이 있으면 열 전체가 들어가는 구간으로 중심을 제한한다.
const anchored = `
if(again==1 && total>2 && passive==0 && assisting==0 &&
   (masses[1]<=0 || masses[total]<=0 || figure[1]==3)){
    begin=1;finish=total;
    while(begin<finish && masses[begin]<=0){begin=begin+1;}
    if(begin<finish && who[begin]==who[begin+1]){
        while(finish>begin && masses[finish]<=0){finish=finish-1;}
    }else{finish=begin;}
    members=finish-begin+1;
    if(members>1 && turn[begin]==0 &&
       (figure[begin]==2 || (figure[begin]==3 && wide[begin]==tall[begin]))){
        cx=pxs[begin];cy=pys[begin];sx=wide[begin];sy=tall[begin];kind=figure[begin];
        side=0;unitspan=sy;
        if(sx<sy-0.0000000001){side=1;unitspan=sx;}
        dx=mxs[begin];dy=mys[begin];vx=speedx[begin];vy=speedy[begin];
        valid=1;stacked=0;strike=0;rounded=0;
        if(unitspan<=0.0000001 || abs(cx)+abs(cy)+members*unitspan+abs(dx)+abs(dy)>=10000000){valid=0;}
        if(cx==pxs[begin+1] && cy==pys[begin+1]){stacked=1;}
        name=who[begin];label=join("@",name);weight=masses[begin];
        i=begin;
        while(i<=finish && valid==1){
            if(masses[i]!=weight || wide[i]!=sx || tall[i]!=sy || mxs[i]!=dx || mys[i]!=dy ||
               figure[i]!=kind || turn[i]!=0 || speedx[i]!=vx || speedy[i]!=vy || join("@",who[i])!=label){valid=0;}
            if(rebound[i]!=0){strike=1;}
            if(stacked==1){
                if(pxs[i]!=cx || pys[i]!=cy){valid=0;}
            }else{
                step=cy-pys[i];offset=cx-pxs[i];
                if(side==1){step=cx-pxs[i];offset=cy-pys[i];}
                if(offset!=0){
                    if(side==0 && kind==2 && total==members+1 && abs(offset)<0.0000000001){rounded=1;}
                    else{valid=0;}
                }
                if(abs(step-(i-begin)*unitspan)>0.000000001){valid=0;}
            }
            i=i+1;
        }
        if(valid==1){
            radius=members*unitspan*0.5;gap=radius-unitspan*0.5;
            midx=cx;midy=cy;
            if(stacked==0){
                if(side==1){midx=cx-gap;}else{midy=cy-gap;}
            }
            if(side==1){base=midx;along=dx;velocity=vx;cross=midy;tangent=dy;span=sy;}
            else{base=midy;along=dy;velocity=vy;cross=midx;tangent=dx;span=sx;}
            source=radius;if(stacked==1){source=unitspan*0.5;}
            bottom=-10000000;top=10000000;
            farleft=bottom;farright=top;monitors=0;deck=0;
            k=1;
            while(k<=total && valid==1){
                if(k==begin){k=finish;}
                else{
                    if(turn[k]!=0 || mxs[k]!=0 || mys[k]!=0 ||
                       speedx[k]!=0 || speedy[k]!=0 || (masses[k]<0 && (kind==3 || figure[k]==-2))){valid=0;}
                    else if(abs(figure[k])>3 && masses[k]==0 && members+1==total && side==0){
                        // 같은 수평 변의 빈 구간 안에서만 지형을 평면으로 다룬다.
                        flat=abs(figure[k]);fw=wide[k];fh=tall[k];footx=midx-pxs[k];
                        valid=0;
                        section=floor((footx/fw-cell(catalog,flat,4))*cell(catalog,flat,5));
                        if(section>=0 && section<cell(catalog,flat,7) && (figure[k]>0 || dy<=0)){
                            strip=cell(catalog,flat,3)+section;reachx=sx*0.5+abs(dx);
                            if(rounded==1){reachx=reachx+0.0000001;}
                            level=pys[k]+cell(sky,strip,10)*fh;
                            if(footx-reachx>cell(sky,strip,8)*fw && footx+reachx<cell(sky,strip,9)*fw &&
                               base-source>=level-0.00000001){
                                bottom=level+radius;ceiling=cell(sky,strip,11);
                                trial=base;if(trial<bottom){trial=bottom;}
                                if(ceiling>cell(catalog,flat,6) || trial+radius+abs(dy)<pys[k]+ceiling*fh-0.00000001){
                                    valid=1;deck=k;
                                    if(rebound[k]!=0){strike=1;}
                                }
                            }
                        }
                    }else if(abs(figure[k])!=2){valid=0;}
                    else if(masses[k]<0){monitors=1;}else{
                        if(rebound[k]!=0){strike=1;}
                        if(side==1){z=pxs[k];depth=wide[k]*0.5;c=pys[k];reach=tall[k]*0.5;}
                        else{z=pys[k];depth=tall[k]*0.5;c=pxs[k];reach=wide[k]*0.5;}
                        if(abs(c-cross)<=reach+span*0.5+abs(tangent)+0.00000001){
                            if(kind==2){reach=reach+span*0.5;}
                            if(abs(c-cross)+abs(tangent)>=reach-0.00000001){
                                if(figure[k]<0 || abs(z-base)+2*radius+abs(along)>=depth-0.00000001){valid=0;}
                                else{
                                    if(kind==3){reach=reach+span*0.5;}
                                    if(cross>=c+reach-0.00000001){
                                        if(c+reach>farleft){farleft=c+reach;}
                                    }else if(cross<=c-reach+0.00000001){
                                        if(c-reach<farright){farright=c-reach;}
                                    }else{valid=0;}
                                }
                            }
                            else if(figure[k]<0 && (side==1 || total-members>1 || along>0)){valid=0;}
                            else if(base-source>=z+depth-0.00000001){
                                if(z+depth+radius>bottom){bottom=z+depth+radius;}
                            }else if(base+source<=z-depth+0.00000001 && figure[k]>0){
                                if(z-depth-radius<top){top=z-depth-radius;}
                            }else{valid=0;}
                        }
                    }
                }
                k=k+1;
            }
            if(top<bottom || farright<farleft){valid=0;}
            if(rounded==1){
                fixed=1;if(begin==1){fixed=total;}
                if(monitors!=0 || bottom<= -10000000 || top!=10000000 ||
                   (deck==0 && abs(midx-pxs[fixed])+abs(dx)+sx*0.5>=wide[fixed]*0.5-0.00000001)){valid=0;}
            }
        }
        if(valid==1){
            travel=along;slide=tangent;
            if(base<bottom){base=bottom;}
            if(base>top){base=top;}
            stop=0;
            if(base+along<=bottom && along<=0){along=bottom-base;if(velocity<0){stop=1;}}
            if(base+along>=top && along>=0){along=top-base;if(velocity>0){stop=1;}}
            stoptangent=0;
            if(cross+tangent<=farleft && tangent<=0){tangent=farleft-cross;stoptangent=1;}
            if(cross+tangent>=farright && tangent>=0){tangent=farright-cross;stoptangent=1;}
            if(strike==1 && (stop==1 || stoptangent==1)){valid=0;}
            // 두 구간으로 꺾인 이동이 감지 영역을 지날 때에는 일반 충돌 계산이 양쪽을 검사한다.
            if(monitors==1 && ((travel!=along && along!=0 && slide!=0) || (slide!=tangent && tangent!=0 && travel!=0))){valid=0;}
        }
        if(valid==1){
            if(side==1){
                dx=along;midx=base;dy=tangent;
                if(stop==1){vx=0;}
                if(stoptangent==1){vy=0;}
            }else{
                dy=along;midy=base;dx=tangent;
                if(stop==1){vy=0;}
                if(stoptangent==1){vx=0;}
            }
            stride=spanid+6;cursor[4]=stride;cursor[5]=2;
            label=join(10000+size(name),cut(join(name,pad),1,spanid));
            if(side==1){low=join("L",label);high=join("R",label);}
            else{low=join("D",label);high=join("U",label);}
            if(stacked==1){
                count=1;
                while(count<members-1){low=join(low,low);high=join(high,high);count=count+count;}
                line=join(low,high);start=count*stride+1;lengthrow=(members-1)*stride-1;
                tally=members*(members-1);
            }else{tally=2*(members-1);}
            staged=0;
            if(stacked==1 && cursor[21]==1 && cursor[25]==0){cursor[5]=3;staged=1;}
            ${singleSurface}
            if(direct==0){${surroundings}}
            again=0;
        }
    }
}`;

// 첫 구간의 순번을 유지한다. 진행하지 않는 압착은 따로 표시해 반복에서 빠져나온다.
export const solve = `
total=cursor[2];priorround=0;oldi=0;oldj=0;oldnx=0;oldny=0;tally=0;round=0;sweeping=0;retried=0;refine=0;again=1;outerend=total;
pad="0000";spanid=4;assisting=0;cursor[5]=0;simple=1;mover=0;sliding=0;passive=1;blocked=0;awake=0;boxend=0;
i=1;
while(i<=total){
    if(i==boxend+1 && figure[i]==2 && turn[i]==0){boxend=i;}
    if(pending[i]==-1){pending[i]=0;}
    if(size(who[i])>spanid){pad=who[i];spanid=size(pad);}
    if(support[i]!=0){
        // 키가 바뀐 물체의 직전 밑면 표시는 턱을 넘는 설정과 별개다.
        if(size(support[i])>50){assisting=1;}
        simple=0;
        if(masses[i]>0 && figure[i]==2 && turn[i]==0 && mys[i]<=0){
            startedge=find(support[i],"#");
            if(startedge>0){
                oldedge=parseFloat(cut(support[i],startedge+1,size(support[i])));
                initialy=pys[i];
                fixed=1;
                while(fixed<=total){
                    if(figure[fixed]==-2 && turn[fixed]==0 && masses[fixed]==0 && mys[fixed]==0 &&
                       abs(pxs[i]-pxs[fixed])*2<wide[i]+wide[fixed]){
                        shelf=pys[fixed]+tall[fixed]*0.5;
                        if(shelf<=oldedge+0.00000001 && shelf>pys[i]-tall[i]*0.5){pys[i]=shelf+tall[i]*0.5;}
                    }
                    fixed=fixed+1;
                }
                if(pys[i]>initialy && cursor[25]==0){
                    // 계산 뒤 적용 전에 태어난 복제본도 변경 전 밑면을 읽는다.
                    support[i]=join(support[i],join("~",pys[i]-initialy));
                }
            }
        }
    }
    if(passive==1){
        if(mxs[i]!=0 || mys[i]!=0){passive=0;}
        else{
            if(masses[i]>=0 && figure[i]!=0){blocked=blocked+1;}
            if(masses[i]>0){awake=1;}
            if(blocked>1 && awake==1){passive=0;}
        }
    }
    if(simple==1){
        if(figure[i]!=2 || turn[i]!=0){simple=0;}
        else if(masses[i]>0){
            if(mover>0 || (mxs[i]!=0 && mys[i]!=0)){simple=0;}
            mover=i;
        }else{
            if(mxs[i]!=0 || mys[i]!=0){
                if(masses[i]==0){simple=0;}
                if(mxs[i]!=0){if(sliding==2){simple=0;}sliding=1;}
                if(mys[i]!=0){if(sliding==1){simple=0;}sliding=2;}
            }
        }
    }
    i=i+1;
}
${siblings}
${anchored}
${column}
${separateRow(advance)}
if(again==1){
stride=61+spanid;cursor[4]=stride;
${measureBand}
if(passive==1 && (total>=8 || simple==0)){${preparePassive}}
if(simple==1){
    if(mover>0 && sliding>0){simple=0;}else{${straight}}
}
}
while(again==1){
    round=round+1;
    ${search}
    if(passive==1){again=0;}else{
    // 뒷부분의 정지 물체끼리는 추가 충격으로 달라지지 않는다. 접촉이 이미 있던 행은 아래에서 남긴다.
    if(limit<1 && round==1 && total>2 && prelogged==0 && masses[total]<=0){
        k=total;
        while(k>1){
            if(masses[k]>0){k=1;}
            else if(mxs[k]!=0 || mys[k]!=0){k=1;}
            else{outerend=k;k=k-1;}
        }
    }
    ${advance}
    if(events==0){again=0;}else{
    before=tally;curved=0;changed=0;passno=0;adjust=1;linked=0;recheck=0;
    while(adjust==1){
        adjust=0;passno=passno+1;p=1;
        while(p<=events){
            ${dequeue}
            if(best<=limit+0.0000000001){
                if(passno==1){
                    if(round==1 && prelogged==0){${movingDirect}}else{${remember}}
                }
                if(targetv>=0){
                    axial=0;
                    if(nx==0){if(abs(ny)==1){axial=1;}}
                    else if(ny==0 && abs(nx)==1){axial=1;}
                    ${response}
                }
            }
            p=p+1;
        }
        if(events<=1 || linked==0){adjust=0;}
        if(adjust==1 && passno>=32+total*total*4){cursor[8]=1;adjust=0;}
        if(adjust==1 && passno==2 && events<=${rows}){${settleAxes}}
    }
    ${release}
    if(recheck==1 && linked==1 && total>2){refine=1;}
    again=0;
    if(limit<1){
        // 같은 두 물체가 나중에 다시 닿아도 시간이 실제로 진행됐다면 남은 구간의 다른 충돌을 계속 찾는다.
        if(changed==1 && (tally>before || (((limit>0 && total>2) || curved==1) && round<32+total*total*4))){
            // 대기열은 첫째 물체 번호의 오름차순이다. 마지막으로 읽은 행까지 다음 검사에 남긴다.
            if(i>=outerend){outerend=i+1;}
            again=recheck;i=1;
            while(again==0 && i<=total){
                if(abs(mxs[i])+abs(mys[i])>0.0000000001){again=1;}
                i=i+1;
            }
        }
        else{
            if(total>2 && sweeping==0 && linked==1 && (recheck==1 || changed==1 || events>1)){
                sweeping=1;again=1;outerend=total;
            }else{
                if(changed==1 && limit==0 && retried==0 && sweeping==1 && refine==1){
                    retried=1;again=1;outerend=total;
                }else{
                    if(changed==1 && limit==0){cursor[8]=1;}
                    limit=1;${advance}
                }
            }
        }
    }
    }
    }
    ${balance}
}
cursor[3]=tally;`;
