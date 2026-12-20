import { dequeue, rowIndex } from './records.mjs';

function impulse(axis) {
    const m = 'm' + axis + 's',
        v = 'speed' + axis,
        d = 'n' + axis;
    return `
    relative=${m}[j]-${m}[i];
    if(${d}*relative>cutoff){
        if(share>0){${m}[i]=${m}[i]+relative*share;}
        if(rest>0){${m}[j]=${m}[j]-relative*rest;}
        adjust=1;changed=1;
    }
    speed=${d}*(${v}[j]-${v}[i])+targetv;
    if(speed>0.0000000001){
        if(share>0){${v}[i]=${v}[i]+${d}*speed*share;}
        if(rest>0){${v}[j]=${v}[j]-${d}*speed*rest;}
        adjust=1;
    }`;
}
const repeatImpulses = `
while(adjust==1){
    adjust=0;passno=passno+1;p=1;
    while(p<=compact){
        if(p==1){
            i=initiali;j=initialj;nx=initialnx;ny=initialny;
            cutoff=initialbest;share=initialextra;targetv=initialtargetv;
        }else{
            src=${rowIndex('p')};
            i=contacts[src];j=contacts[src+1];cutoff=contacts[src+2];share=contacts[src+3];
            nx=contacts[src+4];ny=contacts[src+5];targetv=contacts[src+6];
        }
        rest=1-share;
        if(nx!=0){${impulse('x')}}else{${impulse('y')}}
        p=p+1;
    }
    if(adjust==1 && passno>=32+total*total*4){cursor[8]=1;adjust=0;}
}
`;

// 처음 몇 차례 이후에도 같은 축의 속도가 바뀔 때만 제약을 압축한다.
const recall = `
ma=masses[i];mb=masses[j];freea=ma;freeb=mb;
if(total>2){
    pos="u";neg="d";
    if(nx!=0){pos="r";neg="l";}
    if(nx+ny<0){token=pos;pos=neg;neg=token;}
    if(find(support[i],neg)>0){freea=0;}
    if(find(support[j],pos)>0){freeb=0;}
}`;
export const settleAxes = `
finalrow=i;stable=1;hotx=0;hoty=0;p=1;
while(p<=events && stable==1){
    ${dequeue}
    if(best<=limit+0.0000000001 && targetv>=0){
        if((nx==0 && abs(ny)==1) || (ny==0 && abs(nx)==1)){
            ${recall}
            if(total>2){
                if(freea==0 && mb>0 && find(support[j],neg)==0){stable=0;}
                if(freeb==0 && ma>0 && find(support[i],pos)==0){stable=0;}
            }
            if(nx!=0){
                if(nx*(mxs[j]-mxs[i])>0 || nx*(speedx[j]-speedx[i])+targetv>0){hotx=1;}
            }else{
                if(ny*(mys[j]-mys[i])>0 || ny*(speedy[j]-speedy[i])+targetv>0){hoty=1;}
            }
        }else{stable=0;}
    }
    p=p+1;
}
if(stable==1){
    // 받침 방향이 더 늘지 않으면 비율도 고정된다. 읽은 행 앞부분만 덮어쓴다.
    compact=0;p=1;
    while(p<=events){
        ${dequeue}
        if(best<=limit+0.0000000001 && targetv>=0 && ((nx!=0 && hotx==1) || (ny!=0 && hoty==1))){
            ${recall}
            if(freea+freeb>0){
                share=0;
                if(freea>0){share=1;if(freeb>0){share=freeb/(freea+freeb);}}
                compact=compact+1;
                cutoff=0.0000000001;
                if(ma==0 || mb==0){cutoff=0;}
                if(compact==1){
                    initiali=i;initialj=j;initialnx=nx;initialny=ny;
                    initialextra=share;initialbest=cutoff;initialtargetv=targetv;
                }else{
                    dst=${rowIndex('compact')};
                    contacts[dst]=i;contacts[dst+1]=j;
                    contacts[dst+2]=cutoff;contacts[dst+3]=share;contacts[dst+4]=nx;
                    contacts[dst+5]=ny;contacts[dst+6]=targetv;
                }
            }
        }
        p=p+1;
    }
    ${repeatImpulses}
}
i=finalrow;`;
