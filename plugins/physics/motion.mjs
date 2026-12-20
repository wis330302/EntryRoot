import { interpolate, advanceLite, saveLite } from './cadence.mjs';

// 두 시점 사이에서 사용자가 속도를 바꾸기 전에는 예약한 변위를 먼저 확정한다.
export const air = `
self.freex=120*host.period*host.rate;
self.freey=1.475*self.freex*self.gravity;
self.vy=self.vy-self.freey;
self.slot=-2;`;
const vertical = 'self.vy*self.freex+self.freey*((self.freex-1)/2)';
export const resolveFlight = `
if(self.slot==-2){
    if(self.freex>1){self.freey=${vertical};}
    else{self.freey=self.vy*self.freex;}
    self.freex=self.vx*self.freex;self.slot=-1;
}`;
export const land = 'self.slot=0;move_x(self.freex);move_y(self.freey);';
export const coast = `
self.slot=0;frames=self.freex;
move_x(self.vx*frames);
if(frames>1){move_y(self.vy*frames+self.freey*((frames-1)/2));}else{move_y(self.vy*frames);}`;

// 정수 이동의 뒤 두 걸음은 이진수로 정확히 더할 수 있는 크기로 맞춘다. 나머지는 첫 걸음에서 모두 반영한다.
const third = (axis, field) => `
    if(${axis}!=0 && floor(${axis})==${axis}){
        self.${field}=floor(${axis}*4294967296/3+0.5)/4294967296;
    }else{self.${field}=${axis}/3;}`;
// 실제 이동만 세 화면에 나누고 겹침 해소 거리는 첫 화면에 전부 반영한다.
export const splitThird = `
if(cursor[21]==2 && cursor[25]==0){
    if(cursor[3]>0 && cursor[5]==3){
        savedslot=self.slot;self.freex=mxs[savedslot]/3;self.freey=mys[savedslot]/3;
        mxs[savedslot]=0;mys[savedslot]=0;
    }else{
        ${third('dx', 'freex')}${third('dy', 'freey')}
        if(dy>0 && cursor[3]>0){
            index=self.slot;state=support[index];raised=find(state,"~");
            if(raised>0){self.freey=(dy-parseFloat(cut(state,raised+1,size(state))))/3;}
        }
    }
    if(self.held!=0){
        if(find(self.held,"x")>0){self.freex=0;}
        if(find(self.held,"y")>0){self.freey=0;}
    }
    if(self.freex!=0 || self.freey!=0){
        self.mid=cursor[7]+1;
        dx=dx-self.freex*2;dy=dy-self.freey*2;
    }
}`;
// 위치 지정 블록은 해당 축의 남은 이동량만 0으로 만든다. 장면 전환 뒤의 옛 예약은 무효다.
const applyPending = `
if(self.mid!=0){
    if(abs(self.mid)==cursor[7]+1){
        move_x(self.freex);move_y(self.freey);
        if(self.mid>0 && cursor[21]==7){self.mid=0-self.mid;}else{self.mid=0;}
    }else{self.mid=0;}
}`;
// 보낸 번호를 기준으로 진행한다. 장면 시작 시 이 번호만 먼저 초기화되므로 이전 단계는 이어지지 않는다.
const solve = 'if(cursor[1]+cursor[2]>0){seal();}';
export const clock = {
    pulse: `
    if(cursor[23]==1){
        ${solve}cursor[21]=2;
    }else{if(cursor[23]==2){
        if(cursor[25]==0){cursor[21]=7;}else{cursor[21]=0;cursor[23]=0;}
    }else{
    if(cursor[23]==-1){
        if(cursor[1]+cursor[7]+cursor[21]>0){
            cursor[1]=0;cursor[2]=0;cursor[3]=0;cursor[6]=0;cursor[7]=cursor[7]+2;
            cursor[19]=0;cursor[20]=0;cursor[21]=0;cursor[22]=0;cursor[24]=0;
        }
    }
    if(cursor[25]<=0){
        cursor[21]=1;
    }else{if(cursor[25]==1){
        if(cursor[21]==3){${solve}cursor[21]=4;}else{cursor[21]=3;}
    }else{
        if(cursor[1]+cursor[2]>0){seal();${saveLite}}
        if(cursor[21]==5){cursor[21]=6;}else{cursor[21]=5;}
    }}}}`,
    receive: `if(cursor[21]>0){if(cursor[21]==1){
        ${applyPending}
        if(self.flight==1){${air}}else{publish();}
    }else{if(cursor[21]==7){${applyPending}}else{if(cursor[21]==2){
        if(self.slot<0 && cursor[25]==0){
            if(self.slot==-2){
                frames=self.freex;
                self.freex=self.vx*frames/3;
                if(frames>1){self.freey=(self.vy*frames+self.freey*((frames-1)/2))/3;}
                else{self.freey=self.vy*frames/3;}
            }else{self.freex=self.freex/3;self.freey=self.freey/3;}
            self.slot=0;self.mid=cursor[7]+1;
            move_x(self.freex);move_y(self.freey);
        }
        if(self.slot!=0){commit();}
    }else{if(cursor[21]<5){${interpolate}}else{${advanceLite}}}
    }}}`,
};

// 정지한 지형은 지난 등록 번호와 화면·재질이 모두 같은 동안 좌표와 물성 목록을 다시 만들지 않는다.
export const resting = (dimensions, lastSize) => `
reused=0;
if(mobile==0){if(self.detail==1 && self.solid==1){
    i=self.slot;hx=self.homex;hy=self.homey;stamp=cursor[7];
    if(self.ticket==0-stamp && i==cursor[1]+1 && self.rot==where.rotation &&
       hx==where.x+self.ox && hy==where.y+self.oy && pxs[i]==hx && pys[i]==hy){
        if(self.picture==where.picture_index){reused=1;}
        else if(self.picture==0 && figure[i]!=0 && cursor[25]==0){
            if(self.style!=1 || self.art<0 || self.art+where.picture_index==abs(figure[i])){
                ${dimensions}
                if(width>0 && height>0){
                    if(width==wide[i] && height==tall[i]){reused=1;}
                    else{
                        reused=2;pending[i]=join(10001,${lastSize});
                        wide[i]=width;tall[i]=height;cursor[22]=1;
                    }
                }else{self.detail=0;}
            }
        }
        if(reused>0){
            cursor[1]=i;
            if(reused==1){
                if(i==1){cursor[20]=1;}else{cursor[20]=cursor[20]+1;}
                pending[i]=0;
            }else if(i==1){cursor[20]=0;}
            self.before=i;self.ticket=stamp+1;
            if(mxs[i]!=0 || mys[i]!=0){mxs[i]=0;mys[i]=0;}
            support[i]=self.settings;
        }
    }
}}`;
