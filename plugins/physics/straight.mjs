import { run, cutoff } from './passive.mjs';
import { narrowBand } from './band.mjs';

// 횡방향이 일정하면 모든 정지 면의 허용 거리 중 최솟값 하나로 종점을 구할 수 있다.
function bound(horizontal) {
    const [x, y, w, h, dx, vx] = horizontal
        ? ['pxs', 'pys', 'wide', 'tall', 'mxs', 'speedx']
        : ['pys', 'pxs', 'tall', 'wide', 'mys', 'speedy'];
    return `
    x=${x}[mover];y=${y}[mover];w=${w}[mover];h=${h}[mover];
    sign=1;travel=${dx}[mover];allowed=abs(travel);if(travel<0){sign=-1;}
    bounce=0;blocked=0;
    j=1;
    while(j<=total){
        if(j!=mover && masses[j]==0){
            if(abs(${y}[j]-y)*2<h+${h}[j]${horizontal ? '-0.00000001' : '+0.00000001'}){
                gap=sign*(${x}[j]-x);
                width=(w+${w}[j])*0.5;
                if(abs(gap)<width-0.00000001){
                    if(abs(${y}[j]-y)*2<h+${h}[j]){simple=0;}
                }else{
                    gap=gap-width;
                    if(gap<0 && gap>=-0.00000001){gap=0;}
                    if(gap>=0 && gap<=allowed){
                        if(gap<allowed){allowed=gap;bounce=0;}
                        blocked=1;
                        if(rebound[j]>bounce){bounce=rebound[j];}
                    }
                }
            }
        }
        j=j+1;
    }
    if(simple==1 && blocked==1){
        ${dx}[mover]=sign*allowed;
        if(sign*${vx}[mover]>0){
            if(rebound[mover]>bounce || cursor[25]>0){bounce=rebound[mover];}
            ${vx}[mover]=0-bounce*${vx}[mover];
        }
    }`;
}

// 한 축에서만 움직이는 트리거는 서로의 경로를 막지 않아 모든 교점을 바로 기록한다.
// 등록 순서와 이름 길이를 유지해 숫자·구분자를 포함한 ID를 복원한다.
export const straight = `
if(mover>0){
    if(mxs[mover]!=0){${bound(true)}}else{${bound(false)}}
}
if(simple==1){
    stride=spanid+6;cursor[4]=stride;cursor[5]=2;
    if(passive!=1 || total<8){
    i=1;
    while(i<=total){
        name=who[i];support[i]=join(10000+size(name),cut(join(name,pad),1,spanid));
        i=i+1;
    }
    }
    endrun=0;i=1;
    while(i<total){
        xi=pxs[i];yi=pys[i];
        ${narrowBand}
        if(i<lastpeer){
        width=wide[i];height=tall[i];j=i+1;
        dx=mxs[i];dy=mys[i];
        if(total>=8 && (passive==1 || masses[i]<=0)){
            frame=2;selfpass=0;txi=dx;tyi=dy;${run}
            dx=txi;dy=tyi;
        }
        while(j<=lastpeer){
            rx=xi-pxs[j];gx=(width+wide[j])*0.5-abs(rx);
            hitx=1;
            if(gx<0){
                slip=mxs[j]-dx;if(rx<0){slip=0-slip;}
                if(gx+slip<0){hitx=0;}
            }
            if(hitx==1){
                ry=yi-pys[j];gy=(height+tall[j])*0.5-abs(ry);
                hity=1;
                if(gy<0){
                    slip=mys[j]-dy;if(ry<0){slip=0-slip;}
                    if(gy+slip<0){hity=0;}
                }
                if(hity==1){
                    if((gx<gy && (gy!=0 || dy!=mys[j])) ||
                       (gx==0 && gy==0 && dx==mxs[j] && ry*(dy-mys[j])>0)){
                        if(rx<0){a="L";b="R";}else{a="R";b="L";}
                    }else{
                        if(ry<0){a="D";b="U";}else{a="U";b="D";}
                    }
                    pending[i]=join(pending[i],join(a,support[j]));
                    pending[j]=join(pending[j],join(b,support[i]));
                    tally=tally+2;
                }
            }
            if(passive==1 && total>=8){${cutoff}}
            j=j+1;
        }
        }
        i=i+1;
    }
    if(mover>0){
        pxs[mover]=pxs[mover]+mxs[mover];pys[mover]=pys[mover]+mys[mover];
    }
    if(sliding!=0){
        i=1;
        while(i<=total){
            if(sliding==1){pxs[i]=pxs[i]+mxs[i];}else{pys[i]=pys[i]+mys[i];}
            i=i+1;
        }
    }
    again=0;
}`;
