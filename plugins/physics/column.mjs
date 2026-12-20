import { boundRange, otherRange } from './extent.mjs';

// 하중이 아래를 향할 때에는 맨 아래부터 지지 높이를 더하면 된다.
// 시작과 끝의 가로 겹침, 이웃 밖의 접촉, 바닥과 무관한 감지 영역까지 먼저 확인한다.
const sorted = `
    capacity=2+floor((total+6)/7)*7;
    while(length(contacts)<capacity){append(contacts,0);}
    members=0;i=1;
    while(i<=total && valid==1){
        if(masses[i]>0){
            if(figure[i]!=2 || turn[i]!=0 || rebound[i]!=0 || mys[i]>0 || speedy[i]>0 ||
               wide[i]<0.000001 || tall[i]<0.000001){valid=0;}
            else{
                cy=pys[i];members=members+1;p=members;
                probe=p;
                while(probe>1){
                    if(pys[contacts[p+1]]>cy){contacts[p+2]=contacts[p+1];p=p-1;probe=p;}
                    else{probe=1;}
                }
                contacts[p+2]=i;
            }
        }else{
            if(mxs[i]!=0 || mys[i]!=0 || speedx[i]!=0 || speedy[i]!=0){valid=0;}
        }
        i=i+1;
    }
    if(members<3 || members==total || total-members>6){valid=0;}`;
const chain = `
    i=contacts[3];ground=pys[i]-tall[i]*0.5;
    base=ground;last=ground;prior=ground;
    left=pxs[i];right=left;
    p=3;
    while(p<=members+2 && valid==1){
        j=contacts[p];sx=wide[j]*0.5;sy=tall[j]*0.5;
        x=pxs[j];y=pys[j];dx=mxs[j];
        if(p>3){
            depth=last-(y-sy);w=sx+wide[i]*0.5;rx=x-pxs[i];
            if(depth< -0.00000001 || depth>=w-abs(rx)-0.00000001 ||
               abs(rx+dx-mxs[i])>=w-0.00000001 || y-pys[i]<=abs(sy-tall[i]*0.5)+0.00000001 ||
               y-sy<=prior+0.00000001){valid=0;}
        }
        lo=x-sx;hi=x+sx;
        if(dx<0){lo=lo+dx;}else{hi=hi+dx;}
        if(lo<left){left=lo;}if(hi>right){right=hi;}
        prior=last;last=y+sy;base=base+2*sy;i=j;p=p+1;
    }`;
// 기둥의 모든 자유 낙하 종점이 각자의 지지 높이 아래면 수직 충격으로 평균을 내도 그 높이를 넘지 않는다.
// 수평 경로는 옆면에 가로막혀도 이웃과 계속 겹치고 위아래 모서리를 지나지 않을 때만 따로 처리한다.
const wallColumn = `
wallgroup=0;
if(cursor[25]==0 && assisting==0 && masses[total]==0 && figure[total]>3 &&
   turn[total]==0 && rebound[total]==0 && support[total]==0 && members+1<total){
    rim=cell(catalog,figure[total],1);
    if(cell(book,rim,6)<=0 && cell(book,rim,11)==0){
        wallx=pxs[total];wallwidth=wide[total];
        i=contacts[members+2];facing=1;
        if(pxs[i]>wallx){facing=-1;}
        extent=cell(book,rim,7);
        if(facing==1){plane=cell(book,rim,1)*wallwidth;}
        else{extent=cell(book,rim,8);plane=cell(book,rim,2)*wallwidth;}
        if(extent>0 && wallwidth>0 && tall[total]>0){
            wallx=wallx+plane;plane=plane*facing;
            walllow=pys[total]+cell(book,rim,3)*tall[total];
            wallhigh=pys[total]+cell(book,rim,4)*tall[total];
            j=contacts[3];ground=pys[j]-tall[j]*0.5;
            base=ground;last=ground;floorline=ground;
            left=pxs[j];right=left;priorlo=0;priorhi=0;priorwidth=0;
            wallgroup=total;wallrows="0";p=3;
            while(p<=members+2 && wallgroup>0){
                i=contacts[p];sx=wide[i]*0.5;sy=tall[i]*0.5;
                x=pxs[i];y=pys[i];dx=mxs[i];
                lo=x;hi=x;
                if(dx<0){lo=x+dx;}else{hi=x+dx;}
                if(lo-sx<left){left=lo-sx;}
                if(hi+sx>right){right=hi+sx;}
                if(support[i]!=0 || y-sy<last-0.000000001 || y-sy+mys[i]>=floorline-0.000001 ||
                   abs(x)+abs(y)+abs(dx)+abs(mys[i])+sx+sy>1000000 ||
                   sx<=0.001 || sy<=0.001){wallgroup=0;}
                if(p>3){
                    w=sx+priorwidth-0.000001;
                    if(hi-priorlo>=w || priorhi-lo>=w){wallgroup=0;}
                }
                if(y+sy>=walllow-0.000001 && floorline<=wallhigh+0.000001){
                    if(y-sy>=wallhigh-0.000001 || floorline+2*sy<=walllow+0.000001){wallgroup=0;}
                    else{
                        offset=(x-pxs[total])*facing;
                        gap=plane-offset-sx;inward=dx*facing;
                        if(gap<=0 && gap>=-0.000000001 && offset>=plane-sx &&
                           x==wallx-facing*sx && inward==0 && speedx[i]==0){
                            wallrows=join(wallrows,join("@",10000+i));
                        }else if(gap<=0.000001 || abs(gap-inward)<=0.000001){wallgroup=0;}
                        else if(gap<inward){
                            if(speedx[i]*facing<=0.0000000001){wallgroup=0;}
                            wallrows=join(wallrows,join("@",10000+i));
                        }
                    }
                }
                priorlo=lo;priorhi=hi;priorwidth=sx;
                floorline=floorline+2*sy;last=y+sy;
                if(last>base){base=last;}
                p=p+1;
            }
            if(size(wallrows)==1){wallgroup=0;}
        }
    }
}`;
const wallContacts = `
    name=who[total];
    side="L";opposite="R";
    if(facing<0){side="R";opposite="L";}
    stamp=join(side,join(10000+size(name),cut(join(name,pad),1,spanid)));
    history="0";i=1;
    while(i<total){
        if(find(wallrows,join("@",10000+i))>0){
            pxs[i]=wallx-facing*wide[i]*0.5;speedx[i]=0;
            pending[i]=join(pending[i],stamp);
            name=who[i];history=join(history,join(opposite,join(10000+size(name),cut(join(name,pad),1,spanid))));
            tally=tally+2;
        }
        i=i+1;
    }
    pending[total]=history;`;
const outside = `
    deck=0;k=1;
    while(k<=total && valid==1){
        if(masses[k]<=0 && figure[k]!=0){
            boundtype=abs(figure[k]);${boundRange}
            if(masses[k]==0 && boundtype==2 && turn[k]==0 && rebound[k]==0 &&
                abs(ground-pys[k]-boundy)<=0.00000001 && pxs[k]-boundx<left && pxs[k]+boundx>right){
                if(deck!=0){valid=0;}deck=k;
            }else if(k!=wallgroup && pxs[k]+boundx>=left-0.00000001 && pxs[k]-boundx<=right+0.00000001 &&
                     pys[k]+boundy>=ground-0.00000001 && pys[k]-boundy<=base+0.00000001){valid=0;}
            j=k+1;
            while(j<=total && valid==1){
                if(masses[j]<=0 && figure[j]!=0){
                    otherf=abs(figure[j]);${otherRange}
                    if(abs(pxs[k]-pxs[j])<=boundx+peerx+0.00000001 &&
                       abs(pys[k]-pys[j])<=boundy+peery+0.00000001){valid=0;}
                }
                j=j+1;
            }
        }
        k=k+1;
    }
    if(deck==0){valid=0;}`;
const sign = (peer, dir) =>
    `name=who[${peer}];${dir}=join("${dir === 'low' ? 'U' : 'D'}",join(10000+size(name),cut(join(name,pad),1,spanid)));`;
const place = `
    stride=spanid+6;cursor[4]=stride;cursor[5]=2;
    staged=0;
    if(cursor[21]==1 && cursor[25]==0 && wallgroup==0){cursor[5]=3;staged=1;}
    i=deck;floorline=pys[deck]+tall[deck]*0.5;p=3;
    j=contacts[p];${sign('j', 'high')}
    pending[deck]=join(0,high);
    while(p<=members+2){
        j=contacts[p];
        sy=tall[j]*0.5;pys[j]=floorline+sy;floorline=pys[j]+sy;
        pxs[j]=pxs[j]+mxs[j];if(staged==0){mxs[j]=0;}mys[j]=0;speedy[j]=0;
        ${sign('i', 'low')}
        if(p<=members+1){
            k=contacts[p+1];${sign('k', 'high')}
            if(i<k){low=join(low,high);}else{low=join(high,low);}
        }
        pending[j]=join(0,low);
        i=j;p=p+1;
    }
    tally=2*members;again=0;`;
export const column = `
if(again==1 && total>=4 && total<=64 && passive==0){
if((masses[1]>0 && masses[total]<=0) || (masses[1]<=0 && masses[total]>0)){
    valid=1;
    ${sorted}
    if(valid==1){
        ${wallColumn}
        if(wallgroup==0){${chain}}
        if(valid==1){${outside}}
        if(valid==1){
            ${place}
            if(wallgroup>0){${wallContacts}}
        }
    }
}
}`;
