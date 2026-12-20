// 평행한 두 면 사이의 남은 거리가 그 축에서 허용되는 상대 이동량이다.
// 축 번호와 방향은 한 번만 기록하고 두 물체가 서로 반대 부호로 읽는다.
function axis(code, positions, sizes, deltas, otherPositions, otherSizes) {
    const vertical = code === 1;
    return `
    across=abs(${otherPositions}[1]-${otherPositions}[2])-(${otherSizes}[1]+${otherSizes}[2])*0.5;
    if(${vertical ? 'across<=0.00000001' : 'across< -0.00000001'}){
        span=(${sizes}[1]+${sizes}[2])*0.5;
        offset=${positions}[1]-${positions}[2];
        travel=${deltas}[1]-${deltas}[2];
        reach=span;
        if(cursor[25]==2){reach=span+0.00000001;}
        if(offset>=span && travel<0 && offset+travel<=reach && figure[1]>0${vertical ? '' : ' && figure[2]>0'}){
            cursor[3]=-${code};cursor[4]=span-offset;cursor[5]=1;
        }else{
            if(offset<=0-span && travel>0 && offset+travel>=0-reach && figure[2]>0${vertical ? '' : ' && figure[1]>0'}){
                cursor[3]=-${code};cursor[4]=0-span-offset;cursor[5]=-1;
            }else{
                if(abs(offset)>span+abs(travel)){cursor[3]=-3;}
            }
        }
    }else{if(across>0.00000001){cursor[3]=-3;}}`;
}
// 한쪽만 이동하는 기본 재질에서는 허용 거리와 면 방향을 같은 부호로 복원한다.
function plainAxis(code, positions, sizes, deltas, otherPositions, otherSizes) {
    return `
    gap=abs(${positions}[1]-${positions}[2])-(${sizes}[1]+${sizes}[2])*0.5;
    travel=${deltas}[1]-${deltas}[2];
    if(gap>abs(travel)+0.00000001){
        cursor[3]=-3;
    }else{
        across=abs(${otherPositions}[1]-${otherPositions}[2])-(${otherSizes}[1]+${otherSizes}[2])*0.5;
        if(across>0.00000001){
            cursor[3]=-3;
        }else{
            if(${code === 4 ? 'across<=0.00000001' : 'across< -0.00000001'} && gap>=-0.00000001 && travel*(${positions}[1]-${positions}[2])<0){
                cursor[3]=-${code};
                if(travel<0){cursor[4]=0-gap;cursor[5]=1;}
                else{cursor[4]=gap;cursor[5]=-1;}
            }else{
                if(travel==0){
                    if(abs(gap)<=0.00000001){
                        cursor[3]=-${code};cursor[4]=0;cursor[5]=1;
                        if(${positions}[1]<${positions}[2]){cursor[5]=-1;}

                    }else{
                        if(abs(${otherPositions}[1]-${otherPositions}[2])==(${otherSizes}[1]+${otherSizes}[2])*0.5){
                            cursor[3]=-${code === 4 ? 5 : 4};cursor[4]=0;cursor[5]=1;
                            if(${otherPositions}[1]<${otherPositions}[2]){cursor[5]=-1;}
                        }
                    }
                }
            }
        }
    }`;
}
// 두 물체만 있을 때는 접촉 기록을 만들지 않고 양쪽이 같은 허용 이동량을 읽는다.
const landing = (i, j) =>
    `
if(mys[i]<=0){
    tile=figure[j];
    width=wide[j];height=tall[j];
    dx=pxs[i]-pxs[j];
    bin=floor((dx/width-cell(catalog,tile,4))*cell(catalog,tile,5));
    if(bin>=0 && bin<cell(catalog,tile,7)){
        row=cell(catalog,tile,3)+bin;
        span=wide[i]*0.5+abs(mxs[i]);
        if(dx-span>cell(sky,row,8)*width && dx+span<cell(sky,row,9)*width){
            dy=pys[i]-pys[j];
            gap=dy-tall[i]*0.5-cell(sky,row,10)*height;
            if(gap>=-0.00000001 && dy+tall[i]*0.5<cell(sky,row,11)*height){
                if(gap+mys[i]<=0){
                    cursor[3]=-4;cursor[5]=${3 - 2 * i};cursor[4]=${i === 1 ? '0-gap' : 'gap'};

                }else{cursor[3]=-3;}
            }
        }
    }
}`
        .replaceAll('[i]', '[' + i + ']')
        .replaceAll('[j]', '[' + j + ']');
export const seal = `
cursor[2]=cursor[1];cursor[1]=0;cursor[3]=0;
if(cursor[2]==2){
    pair=4;
    if(cursor[25]!=2){pair=contacts[1]+contacts[2];}
    if(pair==1){
        if(mxs[1]==mxs[2]){
            ${plainAxis(4, 'pys', 'tall', 'mys', 'pxs', 'wide')}
        }else{
            if(mys[1]==mys[2]){${plainAxis(5, 'pxs', 'wide', 'mxs', 'pys', 'tall')}}
        }
    }else{
    if(pair==7 || pair==10){
        if(contacts[1]==6){${landing(2, 1)}}else{${landing(1, 2)}}
    }else{
    if(abs(figure[1])==2 && abs(figure[2])==2 && abs(turn[1])+abs(turn[2])==0 && (masses[1]<=0 || masses[2]<=0)){
        if(mxs[1]==mxs[2]){
            ${axis(1, 'pys', 'tall', 'mys', 'pxs', 'wide')}
        }else{
            if(mys[1]==mys[2]){${axis(2, 'pxs', 'wide', 'mxs', 'pys', 'tall')}}
        }

    }
    }
    }
}`;

// 2체도 계산 시점에 이동량을 확정한다. 적용 도중 광선을 읽어도 순서가 바뀌지 않는다.
function velocity(speed) {
    return `
        delta=${speed}[j]-${speed}[i];
        if(face*delta>0){
            elastic=rebound[i];
            if(rebound[j]>elastic && cursor[25]<=0){elastic=rebound[j];}
            ${speed}[i]=${speed}[j]+elastic*delta;
        }`;
}
export const finishPair = `
if(cursor[3]<0 && cursor[3]!=-3){
    i=1;sign=1;
    if(masses[2]>0){i=2;sign=-1;}
    j=3-i;
    if(cursor[3]< -3){
        if(cursor[3]==-4){mys[i]=cursor[4]*sign;speedy[i]=0;}
        else{mxs[i]=cursor[4]*sign;speedx[i]=0;}
    }else{
        if(masses[i]>0 && masses[j]>=0){
            face=cursor[5]*sign;assist=0;
            if(cursor[3]==-1){
                if(face<0 && size(support[i])>50){
                    rx=pxs[i]-pxs[j];w=(wide[i]+wide[j])*0.5;
                    if(w-abs(rx)<=parseFloat(cut(support[i],27,51))){
                        if(rx<0){w=0-w;}
                        mxs[i]=w-rx+mxs[j];assist=1;
                    }
                }
                if(assist==0){
                    mys[i]=mys[j]+sign*cursor[4];
                    ${velocity('speedy')}
                }
            }else{
                if(size(support[i])>50){
                    rise=(tall[i]+tall[j])*0.5-(pys[i]-pys[j]);
                    if(rise>0 && rise<=parseFloat(cut(support[i],2,26))){
                        mys[i]=rise+mys[j];assist=1;
                    }
                }
                if(assist==0){
                    mxs[i]=mxs[j]+sign*cursor[4];
                    ${velocity('speedx')}
                }
            }
        }
    }
}`;
