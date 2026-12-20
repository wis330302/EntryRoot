import { reserveRows } from './records.mjs';

// 기존 작품은 저장된 시계와 입력 단위로 적분한다. 다음 계산 전에 바뀐 사용자 입력은 유지한다.
export const liteGravity = '1.4755900590000002';
// 초당 속도를 쓰는 작품은 한 걸음 크기를 실제 초로 둔다. 마찰도 같은 시간 간격을 쓴다.
export const secondsMotion = `
steps=host.period*host.rate;
if(self.gravity!=0){
    dv=980*self.gravity*steps;
    self.vx=self.vx+dv*sin(self.heading);
    self.vy=self.vy+dv*cos(self.heading);
}
if(self.resist>0){
    retention=1/(1+steps*self.resist);
    self.vx=self.vx*retention;self.vy=self.vy*retention;
}`;
export const liteTime = `
steps=1;
if(host.rate!=1){
    self.elapsed=self.elapsed+host.rate;
    if(self.elapsed>=1){self.elapsed=self.elapsed-1;}else{steps=0;}
}`;

export const earlyMotion = `
if(steps>0){
    if(self.resist!=0){
        drag=1-self.resist/90*(steps/1.0002);
        if(steps>1.0002){drag=1-self.resist/90*(steps/2);drag=drag*drag;}
        self.vx=self.vx*drag;self.vy=self.vy*drag;
    }
    ax=self.loadx*0.5/self.rho;
    ay=self.loady*0.5/self.rho;
    self.loadx=0;self.loady=0;
    if(self.heading==180){ay=ay-self.gravity;}
    else{ax=ax+self.gravity*sin(self.heading);ay=ay+self.gravity*cos(self.heading);}
    gx=1.475*steps*ax;gy=1.475*steps*ay;
    self.vx=self.vx+gx;self.vy=self.vy+gy;
    if(steps>1.0002){
        lag=(steps-1)/2;
        lagx=gx*lag;lagy=gy*lag;
    }
    self.laststep=steps;
}`;
export const liteMotion = `
if(steps>0){
    dv=${liteGravity}*self.gravity;
    if(self.heading==180){self.vy=self.vy-dv;}
    else{self.vx=self.vx+dv*sin(self.heading);self.vy=self.vy+dv*cos(self.heading);}
    if(self.resist!=0){
        retention=1-self.resist/90;
        self.vx=self.vx*retention;self.vy=self.vy*retention;
    }
}`;
export const splitMotion = `
if(cursor[21]==4){
    self.freex=dx*0.5;self.freey=dy*0.5;
    if(self.held!=0){
        if(find(self.held,"x")>0){self.freex=0;}
        if(find(self.held,"y")>0){self.freey=0;}
    }
    self.mid=cursor[7]+1;
    dx=dx-self.freex;dy=dy-self.freey;
}`;
export const interpolate = `
if(cursor[21]==3){
    if(self.mid>0){
        if(self.mid==cursor[7]+1){move_x(self.freex);move_y(self.freey);}
        self.mid=0;
    }
    publish();
}else{
    if(self.slot==-1){
        self.freex=self.freex*0.5;self.freey=self.freey*0.5;self.mid=cursor[7]+1;
        self.slot=0;move_x(self.freex);move_y(self.freey);
    }else{commit();}
}`;

// 앞 물체가 다음 표본을 등록해도 뒤 물체는 이전 표본을 읽는다. 계산이 끝난 대기열의 칸을 재사용한다.
const saved = ['pxs', 'pys', 'speedx', 'speedy'].map(
    (list) => `cut(join(${list}[i],"|||||||||||||||||||||||||"),1,25)`,
);
const packet = ['"!"', ...saved, 'payload'].reduce((s, v) => `join(${s},${v})`);
export const saveLite = `
${reserveRows}
i=1;
while(i<=cursor[2]){
    payload=pending[i];
    if(cursor[3]<0 && cursor[3]!=-3){payload=who[3-i];}
    contacts[i]=${packet};
    i=i+1;
}`;

const readLite = `
self.ticket=0-cursor[7];
i=self.slot;item=contacts[i];code=cursor[3];self.hits=0;
if(self.solid==1){
    if(code<0 && code!=-3){
        self.single=code;self.peer=cut(item,102,size(item));self.first=cursor[5]*(3-2*i);self.hits=1;
    }
    if(code>0){
        self.first=cut(item,102,size(item));self.stride=cursor[4];self.single=cursor[5];
        self.hits=(size(self.first)-1)/self.stride;
    }
}
if(self.active==1){
    x=parseFloat(cut(item,2,26));y=parseFloat(cut(item,27,51));
    if(find(self.held,"x")==0){move_x(x-self.homex);}
    if(find(self.held,"y")==0){move_y(y-self.homey);}
    if(find(self.held,"a")==0){self.vx=parseFloat(cut(item,52,76))+self.fx;}
    if(find(self.held,"b")==0){self.vy=parseFloat(cut(item,77,101))+self.fy;}
    self.homex=x;self.homey=y;
}
self.held=0;self.fx=0;self.fy=0;`;
const firstLite = `
${liteTime}
${liteMotion}
if(steps>0){
    dx=self.vx;dy=self.vy;
    move_x(dx);move_y(dy);
}`;
export const advanceLite = `
dx=0;dy=0;
if(self.style==0){
    if(self.moving==1){${firstLite}}
}else{
    if(self.ticket==cursor[7] && self.slot>0 && self.ticket>0){
        ${readLite}
    }else{
        if(self.moving==1 && self.ticket==0){${firstLite}}
    }
    vx=self.vx;vy=self.vy;
    publish();
    self.vx=vx;self.vy=vy;
    if(self.slot>0 && (dx!=0 || dy!=0)){
        i=self.slot;pxs[i]=pxs[i]-dx;pys[i]=pys[i]-dy;
        mxs[i]=mxs[i]+dx;mys[i]=mys[i]+dy;
    }
}`;
