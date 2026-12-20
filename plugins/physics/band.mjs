// 역순으로 돌아오는 최대 폭까지 더하면 일부가 뒤섞여도 결과 순서를 바꾸지 않고 먼 쌍을 뺄 수 있다.
// 충격 뒤에는 반지름의 상한만 유지하고, 이동량과 중심 순서의 변화는 다시 잰다.
export const measureBand = `
band=0;lastpeer=total;
if(total>=10){
    along=pxs[total]-pxs[1];vertical=pys[total]-pys[1];
    band=1;extent=abs(along);signorder=1;previouscenter=pxs[1];
    if(abs(vertical)>extent){
        band=2;along=vertical;extent=abs(along);previouscenter=pys[1];
    }
    if(along<0){signorder=-1;}
    widest=0;k=1;backtrack=0;peakcenter=signorder*previouscenter;
    while(k<=total){
        if(band==1){center=pxs[k];jump=abs(mxs[k]);}
        else{center=pys[k];jump=abs(mys[k]);}
        center=signorder*center;
        if(abs(center)>10000000){
            band=0;k=total;
        }else{
            if(center>peakcenter){peakcenter=center;}
            else{if(peakcenter-center>backtrack){backtrack=peakcenter-center;}}
            tile=abs(figure[k]);
            if(tile>3){
                halfwidth=wide[k]*cell(catalog,tile,8);
                halfheight=tall[k]*cell(catalog,tile,9);
            }else{halfwidth=wide[k]*0.5;halfheight=tall[k]*0.5;}
            if(turn[k]!=0){radius=halfwidth+halfheight;}
            else{if(band==1){radius=halfwidth;}else{radius=halfheight;}}
            radius=radius+jump;
            if(radius>widest){widest=radius;}
            if(widest*2+backtrack>=extent){band=0;k=total;}
        }
        k=k+1;
    }
    bandreach=widest*2.0000001+backtrack+0.00001;
    if(bandreach>=extent){band=0;}
    tail=1;
}`;

const endpoint = (axis, pos) => `
edge=signorder*${pos}+bandreach;
while(tail<total && forward==1){
    if(signorder*${axis}[tail+1]>edge){forward=0;}else{tail=tail+1;}
}`;

export const narrowBand = `
if(band!=0){
    if(tail<i){tail=i;}
    forward=1;
    if(band==1){${endpoint('pxs', 'xi')}}else{${endpoint('pys', 'yi')}}
    lastpeer=tail;
}`;

// 첫 구간의 최대 반지름과 이동량의 합은 같은 축에서 모든 물체의 반지름보다 작지 않다.
export const updateBand = `
tail=1;k=1;peakcenter=-10000000;backtrack=0;maxjump=0;
while(k<=total){
    if(band==1){center=pxs[k];jump=abs(mxs[k]);}
    else{center=pys[k];jump=abs(mys[k]);}
    if(abs(center)>10000000){band=0;k=total;}
    else{
        center=signorder*center;
        if(center>peakcenter){peakcenter=center;}
        else{if(peakcenter-center>backtrack){backtrack=peakcenter-center;}}
        if(jump>maxjump){maxjump=jump;}
    }
    k=k+1;
}
bandreach=(widest+maxjump)*2.0000001+backtrack+0.00001;
`;
