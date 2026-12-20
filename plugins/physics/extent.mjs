// 한 축에서 시작점과 끝점이 모두 경계 밖일 때만 건너뛴다.
// 편집자가 그림 밖에 그린 윤곽에는 원래 그림의 절반 대신 실제 최댓값을 쓴다.
function extent(w, h, figure, rot, x, y) {
    return `
    if(${figure}>3){
        ${x}=${w}*cell(catalog,${figure},8);
        ${y}=${h}*cell(catalog,${figure},9);
    }else{${x}=${w}*0.5;${y}=${h}*0.5;}
    if(${rot}!=0){${x}=${x}+${y};${y}=${x};}`;
}
export const selfRange = extent('width', 'height', 'frame', 'turn[i]', 'halfx', 'halfy');
export const otherRange = extent('wide[j]', 'tall[j]', 'otherf', 'turn[j]', 'peerx', 'peery');
export const boundRange = extent('wide[k]', 'tall[k]', 'boundtype', 'turn[k]', 'boundx', 'boundy');
// 회전이 없고 가로 범위를 벗어난 물체는 높이와 세로 좌표에 접근하지 않는다.
const readY = `
    if(j>savedend){otherh=tall[j];ry=y-pys[j];}
    if(peerid>3){peery=otherh*cell(catalog,peerid,9);}else{peery=otherh*0.5;}`;
export const rayRange = `
if(peerid>3){peerx=otherw*cell(catalog,peerid,8);}else{peerx=otherw*0.5;}
if(yaw!=0){${readY}
    peerx=peerx+peery;peery=peerx;
}`;
export const rayHeight = `if(yaw==0){${readY}}`;
export const crosses = (r, m, reach) =>
    'abs(' + r + '+0.5*' + m + ')<=' + reach + '+0.5*abs(' + m + ')+0.00000001';
