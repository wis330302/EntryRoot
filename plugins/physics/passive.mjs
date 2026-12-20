// 이동·충격이 없는 쌍은 순서대로 바로 기록한다. 상대 이름은 매번 포장하지 않는다.
const unit = (x, y) => String(x).padEnd(25, '|') + String(y).padEnd(25, '|');
// 어떤 충격도 받을 수 없는 사각형 두 개는 시작 시점의 겹침만 기록한다.
// 앞에서 만난 움직이는 쌍은 나중에 번호순으로 삽입한다.
const labelled = (index, tag) =>
    'join(join("@",10000+' +
    index +
    '),join(' +
    tag +
    ',join(10000+size(name),cut(join(name,pad),1,spanid))))';
const normal = (x, y) => `ahead="${unit(x, y)}";behind="${unit(-x, -y)}";`;
export const still = `
gx=(width+wide[j])*0.5-abs(rx);
if(gx>=0){
    ry=yi-pys[j];gy=(height+tall[j])*0.5-abs(ry);
    if(gy>=0){
        if(gx<gy){
            if(rx<0){${normal(-1, 0)}}else{${normal(1, 0)}}
        }else{
            if(ry<0){${normal(0, -1)}}else{${normal(0, 1)}}
        }
        if(passive==1){
            pending[i]=join(pending[i],join("@00000",join(ahead,support[j])));
            pending[j]=join(pending[j],join("@00000",join(behind,support[i])));
        }else{
            prelogged=1;
            name=who[j];pending[i]=join(pending[i],${labelled('j', 'ahead')});
            name=who[i];pending[j]=join(pending[j],${labelled('i', 'behind')});
        }
        tally=tally+2;
    }
}`;
const number = (v) => 'cut(join(' + v + ',"|||||||||||||||||||||||||"),1,25)';
const prefix = (x, y) => 'join("@00000",join(' + number(x) + ',' + number(y) + '))';
// 밀어낼 수 있는 쌍이 없으면 나중에 더 빠른 충돌 때문에 취소될 교점도 없다.
export const movingDirect = `
name=who[j];pending[i]=join(pending[i],${labelled('j', 'join(' + number('nx') + ',' + number('ny') + ')')});
name=who[i];pending[j]=join(pending[j],${labelled('i', 'join(' + number('0-nx') + ',' + number('0-ny') + ')')});
tally=tally+2;`;
export const direct = `
if(best<=1.0000000001){
    pending[i]=join(pending[i],join(${prefix('nx', 'ny')},support[j]));
    pending[j]=join(pending[j],join(${prefix('0-nx', '0-ny')},support[i]));
    tally=tally+2;
}`;

// 축 정렬 직사각형에서는 중심이 한 축을 따라 정렬돼 있으면 먼 쪽 전체를 배제한다.
export const preparePassive = `
endrun=0;sortedx=1;sortedy=1;maxw=0;maxh=0;
prevx=pxs[1];prevy=pys[1];
i=1;
while(i<=total){
    name=who[i];support[i]=join(10000+size(name),cut(join(name,pad),1,spanid));
    if(figure[i]!=2 || turn[i]!=0){sortedx=0;sortedy=0;}
    if(wide[i]>maxw){maxw=wide[i];}
    if(tall[i]>maxh){maxh=tall[i];}
    if(pxs[i]<prevx){sortedx=0;}
    if(pys[i]<prevy){sortedy=0;}
    prevx=pxs[i];prevy=pys[i];
    i=i+1;
}`;
export const cutoff = `
if((sortedx==1 && 2*(pxs[j]-xi)>width+maxw) ||
   (sortedy==1 && 2*(pys[j]-yi)>height+maxh)){j=total+1;}`;

// 같은 크기이고 한 축의 간격이 매번 다른 축 이상인 연속 구간만 묶는다.
// 첫 중심부터 두 축 모두 겹치며 주축 총변화 안에서 횡축 전체 폭도 겹쳐야 한다.
function tags(a, b, x, y) {
    return `ahead="${a}";behind="${b}";
    if(simple==0){ahead="${unit(x, y)}";behind="${unit(-x, -y)}";}`;
}
export const run = `
if(i+3<=lastpeer && i>endrun && frame==2 && turn[i]==0 && selfpass==0){
    endrun=i;k=i+1;
    prevx=xi;prevy=yi;
    horizontal=0;positive=0;
    while(k<=total){
        if(figure[k]==2 && wide[k]==width && tall[k]==height && turn[k]==0 &&
           (passive==1 || (masses[k]<=0 && mxs[k]==txi && mys[k]==tyi))){
            xc=pxs[k];yc=pys[k];dx=xc-prevx;dy=yc-prevy;
            if(k==i+1){
                if(abs(dx)>abs(dy)){horizontal=1;}
                if((horizontal==1 && dx>0) || (horizontal==0 && dy>0)){positive=1;}
            }
            valid=0;
            if(horizontal==1){
                if(width<=height && abs(dx)>abs(dy)+0.00000001 &&
                   ((positive==1 && dx>0) || (positive==0 && dx<=0)) && abs(xc-xi)<=width){valid=1;}
            }else{
                if(height<=width && (dx==0 || abs(dy)>abs(dx)+0.00000001) &&
                   ((positive==1 && dy>0) || (positive==0 && dy<=0)) && abs(yc-yi)<=height){valid=1;}
            }
            if(valid==1){endrun=k;prevx=xc;prevy=yc;}else{k=total;}
        }else{k=total;}
        k=k+1;
    }
    if(endrun-i>=3){
        if(horizontal==1){
            if(positive==1){${tags('L', 'R', -1, 0)}}else{${tags('R', 'L', 1, 0)}}
        }else{
            if(positive==1){${tags('D', 'U', 0, -1)}}else{${tags('U', 'D', 0, 1)}}
        }
        low="!";high="!";k=i;
        while(k<=endrun){
            if(simple==1){
                low=join(low,join(behind,support[k]));
                high=join(high,join(ahead,support[k]));
            }else{
                tag=join("@",10000+k);
                if(passive==1){label=support[k];}else{
                    name=who[k];label=join(10000+size(name),cut(join(name,pad),1,spanid));
                    prelogged=1;
                }
                low=join(low,join(tag,join(behind,label)));
                high=join(high,join(tag,join(ahead,label)));
            }
            k=k+1;
        }
        off=1;last=size(high);k=i;
        while(k<=endrun){
            history=pending[k];
            if(k>i){history=join(history,cut(low,2,off));}
            off=off+stride;
            if(k<endrun){history=join(history,cut(high,off+1,last));}
            pending[k]=history;
            k=k+1;
        }
        tally=tally+(endrun-i+1)*(endrun-i);
    }else{endrun=i;}
}
if(i<=endrun){j=endrun+1;}`;
