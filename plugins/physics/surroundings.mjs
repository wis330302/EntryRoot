import { solidPair } from './intersection.mjs';

// 열에서 거리가 먼 물체는 연속 구간 전체를 건너뛴다. 걸칠 수 있는 양 끝은 일반 판정을 그대로 거친다.
const candidates = `
if(side==0){z=pys[fixed];depth=tall[fixed];c=pxs[fixed];reach=wide[fixed];}
else{z=pxs[fixed];depth=wide[fixed];c=pys[fixed];reach=tall[fixed];}
if(abs(c-cross)>abs(tangent)+(span+reach)*0.5+0.000001){endrow=0;}
else{
    whereat=(begin+finish)*0.5+(base-z)/unitspan;
    margin=(depth*0.5+abs(along)+0.000001)/unitspan+0.5;
    cutlow=floor(whereat-margin);cuthigh=floor(whereat+margin)+1;
    if(cutlow>firstrow){firstrow=cutlow;}
    if(cuthigh<endrow){endrow=cuthigh;}
}`;
const axes = `
axis="U";other="D";
if(ny<0){axis="D";other="U";}
if(nx>0){axis="R";other="L";}
if(nx<0){axis="L";other="R";}`;
const insert = `
${axes}
actor=who[i];partner=who[j];
pending[i]=join(pending[i],join(axis,join(10000+size(partner),cut(join(partner,pad),1,spanid))));
pending[j]=join(pending[j],join(other,join(10000+size(actor),cut(join(actor,pad),1,spanid))));
tally=tally+2;`;

// 생성 순간의 접촉이 같으면 같은 방향의 상대 이름을 한 번만 만든다.
const common = `
${axes}
if(u!=begin){tempaxis=axis;axis=other;other=tempaxis;}
partner=who[fixed];
stamp=join(axis,join(10000+size(partner),cut(join(partner,pad),1,spanid)));
i=begin;
while(i<=finish){
    pending[i]=join(pending[i],stamp);
    i=i+1;
}
stamp=join(other,label);lengthsum=1;
while(lengthsum<members){stamp=join(stamp,stamp);lengthsum=lengthsum+lengthsum;}
pending[fixed]=join(pending[fixed],cut(stamp,1,stride*members));
tally=tally+2*members;`;

const initial = `
if(u==begin){rx=cx-pxs[fixed];ry=cy-pys[fixed];}
else{rx=pxs[fixed]-cx;ry=pys[fixed]-cy;}
w=(sx+wide[fixed])*0.5;h=(sy+tall[fixed])*0.5;
if(abs(rx)<=w && abs(ry)<=h){
    sharedhit=1;ny=1;nx=0;if(ry<0){ny=-1;}
    if(w-abs(rx)<h-abs(ry)-0.0000000001){
        nx=1;ny=0;if(rx<0){nx=-1;}
    }
}`;

const inner = `
i=begin;
while(i<=finish){
    shift=(finish+begin-2*i)*unitspan*0.5;
    if(side==0){pxs[i]=midx;pys[i]=midy+shift;}
    else{pxs[i]=midx+shift;pys[i]=midy;}
    if(stop==1 || stoptangent==1){speedx[i]=vx;speedy[i]=vy;}
    mxs[i]=dx;mys[i]=dy;i=i+1;
}`;
const pairList = `
i=begin;
while(i<=finish){
    if(stacked==1){
        pending[i]=join(pending[i],cut(line,start,start+lengthrow));start=start-stride;
    }else{
        item=pending[i];
        if(i>begin){item=join(item,low);}
        if(i<finish){item=join(item,high);}
        pending[i]=item;
    }
    i=i+1;
}`;

// 본체와 복제본을 한 순번에 모아도, 앞쪽 본체·열 안쪽·뒤쪽 본체의 원래 접촉 순서를 보존한다.
export const surroundings = `
${inner}
u=1;
while(u<total){
    v=u+1;
    if(u==begin){${pairList}v=finish+1;}
    while(v<=total){
        firstrow=1;endrow=1;sharedhit=0;
        if(u==begin || v==begin){
            fixed=u;if(u==begin){fixed=v;}
            firstrow=begin;endrow=finish;
            if(deck==0){
                if(stacked==1){${initial}}
                if(sharedhit==0){${candidates}}
            }
        }
        if(sharedhit==1){${common}}
        else{
            p=firstrow;
            while(p<=endrow){
                i=u;j=v;if(i==begin){i=p;}else if(j==begin){j=p;}
                best=2;
                if(deck!=0){
                    nx=0;ny=1;if(i==deck){ny=-1;}
                    if((stacked==1 && cy-source<=level+0.00000001) ||
                        (p==finish && (base<=bottom+0.00000001 || base+along<=bottom+0.00000001))){best=0;}
                }else{
                    xi=pxs[i];yi=pys[i];width=wide[i];height=tall[i];txi=mxs[i];tyi=mys[i];
                    ${solidPair}
                }
                if(best<=1.0000000001){${insert}}
                p=p+1;
            }
        }
        if(v==begin){v=finish;}
        v=v+1;
    }
    if(u==begin){u=finish;}
    u=u+1;
}
i=begin;
while(i<=finish){
    pxs[i]=pxs[i]+dx;pys[i]=pys[i]+dy;
    if(staged==1){mxs[i]=dx;mys[i]=dy;}else{mxs[i]=0;mys[i]=0;}
    i=i+1;
}`;
