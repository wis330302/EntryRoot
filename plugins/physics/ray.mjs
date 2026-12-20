import { limit } from './records.mjs';
import { rayRange, rayHeight } from './extent.mjs';
import { pose, winner } from './snapshot.mjs';
import { intersection } from './intersection.mjs';

export const rayMemo = { prefix: 'erq/', slots: limit, angle: true };

// 면 전체가 위로 열려 있을 때만 시작점의 안팎 판정을 생략한다. 꼭짓점은 원래 경계 순서를 쓴다.
function vertical(remember) {
    return `
    if(otherw>0 && otherh>0){
        px=rx/otherw;
        startx=cell(catalog,otherf,4);unit=cell(catalog,otherf,5);
        bin=floor((px-startx)*unit);
        bins=cell(catalog,otherf,7);
        if(bin>=0 && bin<bins){
            band=cell(catalog,otherf,3)+bin;row=band;
            leftedge=cell(sky,row,5);rightedge=cell(sky,row,6);
            if(px<=leftedge && bin>0){row=row-1;}
            else if(px>=rightedge && bin+1<bins){row=row+1;}
            if(row!=band){leftedge=cell(sky,row,5);rightedge=cell(sky,row,6);}
            if(px>leftedge+0.0000000001 && px<rightedge-0.0000000001 && cell(sky,row,7)>0){
                slope=cell(sky,row,2);
                offset=cell(sky,row,3);
                gap=ry/otherh-slope*px-offset;
                if(gap>0.000000001 && gap*(rightedge-leftedge)>0.00000000001){
                    fall=reach/otherh;
                    covered=1;
                    if(gap<=fall){
                        t=gap/fall;
                        if(t<win){
                            win=t;
                            ${remember ? 'tx=0-slope*otherh;norm=root(tx*tx+otherw*otherw);wx=tx/norm;wy=otherw/norm;which=j;' : ''}
                        }
                    }
                    ${
                        remember
                            ? `
                    // 이 구간의 원래 식을 그대로 다시 쓴다. 월드 직선식으로 바꾸면 소수의 끝자리가 달라진다.
                    if(total==2 && except>0 && except<=2 && rightedge-leftedge>0.001 &&
                       gap>0.000000011 && abs(gap-fall)>0.00000001){
                        if(field!="면 각도"){
                            localleft=startx+bin/unit;localright=startx+(bin+1)/unit;
                            if(localleft>leftedge){leftedge=localleft;}
                            if(localright<rightedge){rightedge=localright;}
                        }
                        if(px>leftedge+0.0000000001 && px<rightedge-0.0000000001){
                            if(field=="면 각도" && otherw>=1 && otherw<=100000 && otherh>=0.01 && otherh<=10000 &&
                               abs(slope)*otherh*(1+(abs(x)+abs(rx))/otherw)+abs(offset)*otherh+abs(y)+abs(ry)<1000000 &&
                               abs(x)+abs(rx)<100000){
                                // 각도만 읽는 동안에는 같은 면의 법선이 같다. 거리·교점 요청은 원래 식으로 계산한다.
                                span=2;
                                cursor[11]=otherw*((leftedge+rightedge)*0.5);
                                cursor[12]=otherw*((rightedge-leftedge)*0.5-0.000000001);
                                cursor[13]=slope*otherh/otherw;cursor[14]=offset*otherh;
                                cursor[16]=x-rx;cursor[17]=y-ry;
                            }else if(field!="면 각도"){
                                span=1;
                                cursor[11]=leftedge+0.0000000001;
                                cursor[12]=rightedge-0.0000000001;
                                cursor[13]=slope;cursor[14]=offset;
                            }
                        }
                        if(span>0 && win>1){
                            tx=0-slope*otherh;norm=root(tx*tx+otherw*otherw);
                            wx=tx/norm;wy=otherw/norm;which=j;
                        }
                    }`
                            : ''
                    }
                }
            }
            if(covered==0 && otherw>0.01 && otherh>0.01 && otherw<1000000 && otherh<1000000){
                top=cell(sky,band,8);bottom=cell(sky,band,9);
                if(top>bottom){
                    py=ry/otherh;
                    if(py>bottom && py<top && abs(otherw/otherh-cell(sky,band,10))<0.000000000001){
                        covered=1;
                        if(win>0){
                            win=0;
                            ${
                                remember
                                    ? `
                            segment=cell(sky,band,11);
                            tx=cell(book,segment,10)*otherh;ty=0-cell(book,segment,9)*otherw;
                            norm=root(tx*tx+ty*ty);wx=tx/norm;wy=ty/norm;which=j;`
                                    : ''
                            }
                        }
                    }
                }
            }
        }
    }`;
}
// 같은 세대의 일반 교점은 발신자를 제외한 최솟값이다. 월드 거리는 빠졌던 한 물체만 더 검사한다.
const includeOrigin = `
    if(cursor[9]==cursor[7] && total>0){
        except=cursor[10];
        if(except>=0 && except<=total && size(except)<=4 && cursor[11]==x && cursor[12]==y &&
           cursor[13]==direction && cursor[14]==distance){
            win=cursor[15];
            if(except==0){j=total+1;}else{j=except;total=except;}
        }
    }`;
function sweep(exclude, distanceOnly) {
    return `
    reach=abs(distance);
    if(direction==180){mx=0;my=0-reach;midrayx=0;paddingx=0.00000001;}
    else{mx=reach*sin(direction);my=reach*cos(direction);midrayx=0.5*mx;paddingx=abs(midrayx)+0.00000001;}
    win=2;prepared=0;
    midrayy=0.5*my;paddingy=abs(midrayy)+0.00000001;
    savedend=0;
    if(cursor[22]==1){savedend=cursor[1];}
    total=cursor[2];j=1;
    ${distanceOnly ? includeOrigin : ''}
    while(j<=total){
        ${exclude ? 'if(j!=except){' : ''}
        ${pose}
        if(otherf!=0){
            peerid=abs(otherf);${rayRange}
            if(abs(rx+midrayx)<=peerx+paddingx){
                ${rayHeight}
                covered=0;
                if(direction==180 && yaw==0){
                    if(otherf>3){${vertical(!distanceOnly)}}
                    else if(peerid==2 && otherw>0 && otherh>0 && abs(rx)<=peerx && ry>peery+0.00000001){
                        // 상자 위에서 아래로만 쏘면 한쪽 통과 면도 윗변이 처음 만나는 면이다.
                        covered=1;
                        if(ry-reach<=peery){
                            t=(ry-peery)/reach;
                            if(t<win){win=t;${distanceOnly ? '' : 'wx=0;wy=1;which=j;'}}
                        }
                    }
                }
                if(covered==0 && abs(ry+midrayy)<=peery+paddingy){
                    if(prepared==0){width=0;height=0;selfpass=0;sa=0;ca=1;prepared=1;}
                    ${intersection(true, distanceOnly)}
                    if(best<win){win=best;${distanceOnly ? '' : 'wx=nx;wy=ny;which=j;'}}
                }
            }
        }
        ${exclude ? '}' : ''}
        j=j+1;
    }`;
}

// 일반 물체 번호의 범위를 넘는 값에는 한 선분의 두 끝과 직선식을 저장한다.
export const traceRay = `
span=0;
${sweep(true, false)}
cursor[9]=cursor[7];cursor[15]=win;
if(span>0){cursor[10]=span*${limit}+except;}
else{
    cursor[10]=except;cursor[11]=x;cursor[12]=y;cursor[13]=direction;cursor[14]=distance;
}
if(span==2){cursor[18]=atan_radian(wx/wy);}
else if(win<=1 || span==1){cursor[16]=wx;cursor[17]=wy;${winner}}`;
export const worldDistance = `
${sweep(false, true)}
answer="없음";
if(win<=1){answer=reach*win;}
return answer;`;
// 쏜 물체의 자세만 바뀌어도 상대가 움직이거나 바뀐 경우에는 이전 면을 쓰지 않는다.
export const carryRay = `
if(cursor[9]==cursor[7] && cursor[1]==cursor[2] && cursor[19]==0 && cursor[25]==0){
    slot=cursor[10];
    if(slot>${limit}){
        // 같은 모양에서 위치만 바뀐 경우 기준점만 옮긴다. 수집 중에는 직전 화면의 기준점을 쓴다.
        if(slot>${2 * limit}){peer=${3 + 2 * limit}-slot;}
        else{peer=${3 + limit}-slot;}
        if(masses[peer]==0 && mxs[peer]==0 && mys[peer]==0){
            saved=pending[peer];
            if(size(saved)<=5){cursor[9]=cursor[7]+1;}
            else if(cut(saved,6,6)=="?"){
                if(slot>${2 * limit}){cursor[16]=pxs[peer];cursor[17]=pys[peer];}
                cursor[9]=cursor[7]+1;
            }
        }
    }else{
        total=cursor[1];fixed=cursor[20];
        if(fixed==total){if(cursor[22]==0){cursor[9]=cursor[7]+1;}}
        else if(fixed==total-1){
            // 반복 광선 묶음은 입력 표시 바로 다음 칸에 발신자 번호를 남긴다.
            if(find(slot,"${rayMemo.prefix}")==1){slot=cursor[11];}
            if(slot>0 && slot<=total && masses[slot]>0){cursor[9]=cursor[7]+1;}
        }
    }
}`;
const alongFace = `
if(cursor[10]==slot+${limit} && direction==180 && slot>0 && slot<=2){
    peer=3-slot;
    if(cursor[22]==0 || peer>cursor[1] || size(pending[peer])<=5){
        px=(x-pxs[peer])/wide[peer];
        if(px>cursor[11] && px<cursor[12]){
            height=tall[peer];
            gap=(y-pys[peer])/height-cursor[13]*px-cursor[14];
            if(gap>0.000000011){
                fall=abs(distance)/height;
                if(gap>fall){cursor[15]=2;}else{cursor[15]=gap/fall;}
                use=1;
            }
        }
    }
}
`;
const resultFields = `
win=cursor[15];
if(win<=1){
    if(result=="면 각도"){
        if(cursor[10]>${2 * limit}){answer=cursor[18];}else{
            ny=cursor[17];
            if(ny!=0){
                answer=atan_radian(cursor[16]/ny);if(ny<0){answer=answer+180;}
            }else{answer=90;if(cursor[16]<0){answer=-90;}}
        }
    }
    else{if(result=="오브젝트"){answer=cursor[18];}
    else{if(result=="면 x"){answer=cursor[16];}
    else{if(result=="면 y"){answer=cursor[17];}
    else{
        answer=abs(distance)*win;
        if(result=="x 좌표"){answer=x+sin(direction)*answer;}
        if(result=="y 좌표"){answer=y+cos(direction)*answer;}
    }}}}
}else{answer="없음";}
`;

// 위로 열린 구간에서는 방향과 각도 출력이 같을 때만 법선을 재사용한다.
const angleWindow = `
if(cursor[10]==slot+${2 * limit} && direction==180 && result=="면 각도" && slot>0){
    px=x-cursor[16];
    if(abs(px-cursor[11])<cursor[12] && abs(x)+abs(y)<1000000){
        gap=y-cursor[17]-px*cursor[13]-cursor[14];extent=abs(distance);
        if(gap>0.0002 && abs(gap-extent)>0.000002){
            if(gap>extent){win=2;answer="없음";}else{win=gap/extent;answer=cursor[18];}
            cursor[15]=win;
            use=2;
        }
    }
}`;
export function cast(hit) {
    const trace = 'trace_ray(x,y,direction,distance,slot,' + (hit ? '0' : 'result') + ');';
    return `
    ${hit ? '' : 'use=0;'}
    if(cursor[2]==0){cursor[15]=2;}else{
        stamp=cursor[7];ticket=self.ticket;
        if(abs(ticket)==stamp){slot=self.slot;}else{if(ticket>stamp){slot=self.before;}else{slot=0;}}
        if(cursor[9]!=stamp){${trace}}
        else if(cursor[10]==slot){
            if(cursor[11]!=x || cursor[12]!=y || cursor[13]!=direction || cursor[14]!=distance){${trace}}
        }else{
            ${hit ? 'use=0;' : angleWindow + 'else '}${alongFace}
            if(use==0){${trace}}
        }
    }
    ${
        hit
            ? 'return cursor[15]<=1;'
            : `
    if(use!=2){${resultFields}}
    return answer;`
    }`;
}
