// 가로 투영이 두 번 이상 겹치거나 옆으로 움직이면 기존 전체 탐색을 사용한다.
const axis = (sign) => '0'.padEnd(25, '|') + String(sign).padEnd(25, '|');
const partner = (i, j, sign) => `
name=who[${j}];
pending[${i}]=join(join("0@00000${axis(sign)}",10000+size(name)),cut(join(name,pad),1,spanid));`;

export const isolated = `
if(cursor[2]>2 && cursor[25]!=2){
    total=cursor[2];ascending=1;
    if(pxs[1]>pxs[total]){ascending=-1;}
    possible=1;overlap=0;falling=0;general=0;i=1;
    while(i<=total && possible==1){
        if(mxs[i]!=0 || turn[i]!=0){possible=0;}else{
            if(mys[i]!=0){
                if(falling!=0){possible=0;}
                falling=i;
            }
            tile=abs(figure[i]);half=wide[i]*0.5;
            if(figure[i]!=2 || support[i]!=0){general=1;}
            if(tile>3){half=wide[i]*cell(catalog,tile,8);}
            center=pxs[i]*ascending;
            if(i==1){edge=center+half;}else{
                if(center-half>edge+0.00000001){
                    previous=edge;edge=center+half;
                }else{
                    if(overlap!=0 || (i>2 && center-half<=previous+0.00000001)){possible=0;}
                    overlap=i;
                    if(center+half>edge){edge=center+half;}
                }
            }
        }
        i=i+1;
    }
    if(possible==1){
        if(overlap==0){done=1;}
        else{if(general==1 && falling>0 && (falling==overlap || falling==overlap-1)){
            i=falling;j=overlap*2-1-i;
            if(figure[i]==2 && abs(figure[j])==2 && masses[i]>0 && masses[j]==0 &&
               mys[i]< -0.0000000001 && speedy[i]< -0.0000000001 && speedy[j]==0 &&
               rebound[i]==0 && rebound[j]==0 && abs(pxs[i]-pxs[j])*2<wide[i]+wide[j]){
                span=(tall[i]+tall[j])*0.5;
                dy=pys[i]-pys[j];
                // 한쪽 통과 면에서는 미세한 위아래 차이도 시작 접촉이다. 일반 사각형은 실제 도달 시각을 유지한다.
                onsurface=0;
                if(abs(dy-span)<0.00000001){
                    if(figure[j]<0 || (dy<span && (wide[i]+wide[j])*0.5-abs(pxs[i]-pxs[j])>0.00000001)){
                        onsurface=1;
                    }
                }
                if(dy>=span || onsurface==1){
                    if(onsurface==1 || dy+mys[i]<=span){
                        travel=mys[i];fraction=0;
                        if(onsurface==0){fraction=(span-dy)/travel;}
                        if(fraction<=1.0000000001){
                            if(fraction>1){fraction=1;}
                            if(fraction>0){pys[i]=pys[i]+travel*fraction;}
                            // 충격 계산을 거친 두 축과 같은 숫자형을 돌려준다.
                            mys[i]=0;speedx[i]=speedx[i]+0;speedy[i]=speedy[i]-speedy[i];
                            pad=who[i];spanid=size(pad);
                            if(size(who[j])>spanid){pad=who[j];spanid=size(pad);}
                            k=1;
                            while(k<=total){
                                if(pending[k]==-1){pending[k]=0;}
                                k=k+1;
                            }
                            ${partner('i', 'j', 1)}
                            ${partner('j', 'i', -1)}
                            cursor[3]=2;cursor[4]=61+spanid;cursor[5]=0;done=1;
                        }
                    }else{if(dy-span>=0.00000001){done=1;}}
                }
            }
        }}
    }
    if(done==1 && cursor[3]==0 && falling>0){
        pys[falling]=pys[falling]+mys[falling];mys[falling]=0;
    }
}`;
