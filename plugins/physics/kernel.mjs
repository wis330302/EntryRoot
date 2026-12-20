import { slide } from './terrain.mjs';
import { air, land, coast, resolveFlight, resting, splitThird } from './motion.mjs';
import { earlyMotion, liteMotion, liteGravity, liteTime, splitMotion, secondsMotion } from './cadence.mjs';
import {
    lastSize,
    savePose,
    saveShape,
    saveMark,
    clearPoses,
    settle,
    lastHeight,
    spawnOrigin,
    oldPosition,
} from './snapshot.mjs';
import { screenTest } from './screen.mjs';
import { cast, traceRay, worldDistance, carryRay } from './ray.mjs';
import { seal, finishPair } from './face.mjs';
import { isolated } from './isolated.mjs';
import { carry } from './support.mjs';
import { readContact, header, limit, finalizeSides } from './records.mjs';
import { heldColumn } from './held-column.mjs';
import { solve } from './solver.mjs';

// 입력과 결과를 분리해 앞에서 움직인 물체도 뒤에서 같은 출발점으로 읽는다.
export const initial = {
    moving: 0,
    solid: 0,
    style: 0,
    sensor: 0,
    through: 0,
    xstep: 0,
    ystep: 0,
    vx: 0,
    vy: 0,
    gravity: 1,
    heading: 180,
    resist: 0,
    elastic: 0,
    rho: 1,
    xsize: 1,
    ysize: 1,
    ox: 0,
    oy: 0,
    lock: 0,
    bearing: 0,
    art: 0,
    slot: 0,
    first: 0,
    hits: 0,
    picture: 0,
    w: 0,
    h: 0,
    kx: 1,
    ky: 1,
    selected: '',
    detail: 0,
    ticket: 0,
    active: 0,
    homex: 0,
    homey: 0,
    single: 0,
    peer: '',
    stride: 0,
    freex: 0,
    freey: 0,
    settings: 0,
    rot: 0,
    flight: 0,
    held: 0,
    fx: 0,
    fy: 0,
    before: 0,
    mid: 0,
    elapsed: 0,
    loadx: 0,
    loady: 0,
    laststep: 1,
    material: 0,
    birthx: 1,
    birthy: 1,
};
const position = { who: 'owner', pxs: 'x', pys: 'y', wide: 'width', tall: 'height' };
const motion = { mxs: 'ux*steps-lagx', mys: 'uy*steps-lagy', speedx: 'ux', speedy: 'uy' };
const material = { figure: 'shapeid', turn: 'angle', rebound: 'self.elastic' };
const traits = { ...motion, ...material, masses: 'bodymass' };
export const columns = {
    ...position,
    ...traits,
    pending: '0',
    support: 'self.settings',
};
export const shared = {
    cursor: [...header],
    ...Object.fromEntries(Object.keys(columns).map((k) => [k, []])),
    contacts: [0, 0],
};
const write = (map, at) =>
    Object.entries(map)
        .map(([k, value]) => k + '[' + at + ']=' + value + ';')
        .join('\n');
const record = (map, at) => `
if(${at}>length(${Object.keys(map)[0]})){
    ${Object.entries(map)
        .map(([k, value]) => 'append(' + k + ',' + value + ');')
        .join('\n')}
}else{
    if(prior!=0 || i>cursor[2]){
        ${write({ ...position, figure: 'shapeid', turn: 'angle' }, at)}
    }
    ${write({ ...motion, rebound: 'self.elastic', masses: 'bodymass' }, at)}
    ${saveMark}
    support[i]=self.settings;
}`;
const materialShape = (style, solid, width, height) => `
    if(${style}==1){
        art=self.art;
        if(art==0){
            a=3;stop=cell(lookup,2,2)+3;
            while(a<stop){
                key=cell(lookup,a,1);
                if(key==owner || (key=="*" && cell(lookup,a,3)==self.selected)){
                    art=cell(lookup,a,2);
                    if(key=="*"){art=0-art;a=stop;}
                }
                a=a+1;
            }
            self.art=art;
        }
        shapeid=0;
        if(art>0){shapeid=art+self.picture;}
        if(art<0){shapeid=1-art;}
        if(shapeid>3 && cell(catalog,shapeid,1)==cell(catalog,shapeid,2)){shapeid=0;}
    }else{shapeid=${style};}
    if(${solid}*${width}*${height}==0){shapeid=0;}
`;
const shape = materialShape('self.style', 'self.solid', 'self.w', 'self.h');
const artwork = `
if(costume==metric.pictureIndex){
    pw=metric.renderedWidth;ph=metric.renderedHeight;
}else{
    offset=(costume-1)*20;
    pw=1*cut(metric.pictureSizes,offset+1,offset+10);
    ph=1*cut(metric.pictureSizes,offset+11,offset+20);
}`;
const dimensions = `
costume=where.picture_index;
self.picture=costume;
${artwork}
width=abs(pw*self.xsize*self.kx);height=abs(ph*self.ysize*self.ky);
self.w=width;self.h=height;`;
const resize = dimensions + 'self.detail=0;';
// 기준 걸음의 첫 낙하량은 1.475다. 여러 걸음이 합쳐질 때 마지막 속도가 앞선 걸음에 소급되지 않게 한다.
const normalMotion = `
if(self.gravity!=0){
    dv=1.475*steps*self.gravity;
    if(self.heading==180){
        self.vy=self.vy-dv;
        if(steps>1){lagy=0-dv*((steps-1)/2);}
    }else{
        gx=dv*sin(self.heading);gy=dv*cos(self.heading);
        self.vx=self.vx+gx;self.vy=self.vy+gy;
        if(steps>1){
            lag=(steps-1)/2;
            lagx=gx*lag;lagy=gy*lag;
        }
    }
}
if(self.resist>0){
    retention=1/(1+steps/120*self.resist);
    self.vx=self.vx*retention;self.vy=self.vy*retention;
    lagx=lagx*retention;lagy=lagy*retention;
}`;
const integrate = `
if(cursor[25]==0){${normalMotion}}
else{if(cursor[25]==1){${earlyMotion}}else{
    if(cursor[25]==2){${liteMotion}}else{${secondsMotion}}
}}`;
// 콜라이더가 없는 몸체는 자기 이동량만 다음 적용 시점까지 보관한다.
const flight = `
if(mobile==1){
    steps=120*host.period*host.rate;
    lagx=0;lagy=0;
    ${integrate}
    self.freex=self.vx*steps-lagx;self.freey=self.vy*steps-lagy;
    self.slot=-1;
}`;
// 슬롯, 그림, 회전과 활동 상태가 모두 같을 때만 지난 표본의 재질을 유지한다.
const register = `
    stamp=cursor[7];ticket=self.ticket;
    if(abs(ticket)==stamp){self.before=self.slot;}else{if(ticket!=0 || self.before>=0){self.before=0;}}
    if(self.held!=0){self.held=0;self.fx=0;self.fy=0;}
    solid=self.solid;
    if(mobile+solid>0){
        if(cursor[1]>=${limit}){
            self.slot=0;self.ticket=0;self.hits=0;self.active=0;
            cursor[24]=cursor[24]+1;
        }else{
        i=cursor[1]+1;cursor[1]=i;if(i==1){cursor[20]=0;}
        if(cursor[25]==2){${liteTime}}else{steps=120*host.period*host.rate;}
        lagx=0;lagy=0;
        awake=mobile;
        if(awake==1){
            if(steps>0){${integrate}}else{awake=0;}
        }
        ux=self.vx;uy=self.vy;
        x=where.x+self.ox;y=where.y+self.oy;
        ride=0;same=0;
        if(self.detail==1){
            if(self.slot==i && ticket==0-stamp && self.picture==where.picture_index &&
                self.rot==where.rotation && self.active==awake){same=1;}
        }
        if(same==1){
            ${savePose}
            if(prior!=0 || i>cursor[2]){pxs[i]=x;pys[i]=y;}
            if(awake==1){
                ${write(motion, 'i')}
                if(self.hits>0){if(abs(self.homex-x)<0.00000001 && abs(self.homey-y)<0.00000001){ride=-1;}}
            }else{
                if(self.hits>0 && (mxs[i]!=0 || mys[i]!=0)){mxs[i]=0;mys[i]=0;}
                if(prior==0 && x==self.homex && y==self.homey){cursor[20]=cursor[20]+1;}
                if(mobile==0 && self.hits>0 && self.sensor==0 && abs(figure[i])==2 && turn[i]==0 &&
                   (abs(self.homex-x)>0.00000001 || abs(self.homey-y)>0.00000001)){
                    ride=i;cursor[19]=1;speedx[i]=x-self.homex;speedy[i]=y-self.homey;
                }
            }
            ${saveMark}
            support[i]=self.settings;
        }else{
            if(cursor[6]<0){cursor[6]=0;}
            prevslot=self.before;mirrored=0;
            ${lastHeight}
            if(prevslot<0){
                earlierh=0-prevslot;self.before=0;
                if(abs(y-self.freey)<0.00000001){
                    reboundx=x;reboundy=self.homey;
                    if(abs(x-self.freex)<0.00000001){reboundx=self.homex;}
                    // 같은 위치의 앞 행과 반올림 차이만 남으면 열 전체를 한 번에 처리할 수 있다.
                    if(i>1 && abs(pxs[i-1]-reboundx)+abs(pys[i-1]-reboundy)<0.0000000001 &&
                       join("@",who[i-1])==join("@",owner)){
                        reboundx=pxs[i-1];reboundy=pys[i-1];
                    }
                    mirrored=1;
                }
            }
            if(self.detail==3 && mirrored==0 && awake==1 && i>1){
                // 처음 생긴 복제본은 같은 원본 직전 행의 화면 반올림과 현재 좌표가 모두 맞을 때만 복원한다.
                j=i-1;
                if(x!=pxs[j] || y!=pys[j]){
                if(self.freex==x && self.freey==y && join("@",who[j])==join("@",owner)){
                    px=(pxs[j]-self.ox-host.frame_x)*host.frame_zoom;
                    py=(pys[j]-self.oy-host.frame_y)*host.frame_zoom;
                    if(abs(floor(py*100+0.5)/100-where.screenY)<0.00000001 && abs(floor(px*100+0.5)/100-where.screenX)<0.00000001){
                        reboundx=pxs[j];reboundy=pys[j];mirrored=1;
                    }
                }}
            }
            self.slot=i;self.active=awake;angle=where.rotation;self.rot=angle;
            if(self.picture!=where.picture_index){${dimensions}}else{width=self.w;height=self.h;}
            if(self.lock==1){angle=self.bearing;}
            ${materialShape('self.style', 'solid', 'width', 'height')}
            stable=1;
            if(self.sensor==1){bodymass=-1;}else{if(awake==0){bodymass=0;}else{bodymass=width*height*self.rho;}}
            if(awake==0 && (ux!=0 || uy!=0)){stable=0;}
            self.detail=stable;
            if(self.through==1){shapeid=0-shapeid;}
            ${saveShape}
            ${record(columns, 'i')}
            if(mirrored==1){pxs[i]=reboundx;pys[i]=reboundy;}
            if(earlierh>0){if(earlierh<height && bodymass>0 && shapeid==2 && angle==0 &&
               (mirrored==1 || ticket==0-stamp)){
                support[i]=join(self.settings,join("#",pys[i]-earlierh*0.5));
            }}
            if(mobile==1 && steps==0){
                speedx[i]=0;speedy[i]=0;mxs[i]=0;mys[i]=0;
            }
            if(i<=2){if(cursor[25]!=2){
                profile=2;
                if(angle==0 && self.through==0 && self.elastic==0 && bodymass>=0 && stable==1){
                    if(awake==1){
                        if(shapeid==2 && bodymass>0){
                            profile=1;
                            if(self.settings!=0){profile=4;}
                        }
                    }else{
                        if(shapeid==2){profile=0;}
                        if(shapeid>3){profile=6;}
                    }
                }
                contacts[i]=profile;
            }}
        }
        self.homex=x;self.homey=y;
        self.ticket=stamp+1;
        }
    }else{self.slot=0;self.ticket=stamp+1;self.hits=0;self.active=0;}`;
// 충돌체 없는 직접 호출도 수신부에서 처리할 때와 같은 낙하식을 쓴다.
const sample = `
if(self.style==0){
    if(self.flight==1){${air}}else{mobile=self.moving;${flight}}
}else{
    mobile=self.moving;
    ${resting(dimensions, lastSize)}
    if(reused==0){${register}}
}`;
// 표본과 같은 세대에만 적용한다. 새 복제본은 부모의 번호로 이동하지 않는다.
const apply = `
i=self.slot;
if(i<0){
    if(i==-2){${coast}}else{${land}}
}else{
if(self.ticket==cursor[7] && i>0){
    self.ticket=0-cursor[7];
    if(cursor[20]!=-1){
    if(cursor[6]<0 && self.held==0 && self.solid==1 && cursor[21]!=4){
        history=pending[i];self.first=history;self.stride=10;self.single=2;self.hits=(size(history)-1)/10;
        if(self.active==1){
            x=pxs[i];y=pys[i];
            dx=x-self.homex;dy=y-self.homey;${splitThird}
            move_x(dx);move_y(dy);
            self.vx=speedx[i];self.vy=speedy[i];self.homex=x;self.homey=y;
        }
    }else{
    hits=0;
    code=cursor[3];
    if(code<0){
        if(code!=-3 && self.solid==1){
            self.single=code;self.peer=who[3-i];self.first=cursor[5]*(3-2*i);hits=1;
        }
    }else{
        if(code>0 && self.solid==1){
            history=pending[i];hits=size(history)-1;
            if(hits>0){
                stride=cursor[4];self.first=history;self.stride=stride;self.single=cursor[5];
                if(self.single==4 && cut(history,1,1)=="!"){
                    hits=parseFloat(cut(history,2,6))-10000;
                    self.first=cut(history,6,size(history));
                }else{
                    if(self.single==3){self.single=2;}
                    hits=hits/stride;
                }
            }
        }
    }
    self.hits=hits;
    if(self.active==1){
        if(code<0 || cursor[2]==1){
            dx=mxs[i];dy=mys[i];
        }else{
            dx=pxs[i]-self.homex;dy=pys[i]-self.homey;
        }
        ${splitMotion}
        ${splitThird}
        if(self.held==0){
            move_x(dx);move_y(dy);
            if(hits>0 && masses[i]>0){
                self.vx=speedx[i];self.vy=speedy[i];
                self.homex=pxs[i];self.homey=pys[i];
            }
        }else{
            if(find(self.held,"x")==0){move_x(dx);}
            if(find(self.held,"y")==0){move_y(dy);}
            if(hits>0 && masses[i]>0){
                if(find(self.held,"a")==0){self.vx=speedx[i]+self.fx;}
                if(find(self.held,"b")==0){self.vy=speedy[i]+self.fy;}
            }
            self.held=0;self.fx=0;self.fy=0;
        }
    }
    }}
}
}`;
const direction = `
degrees=90;
if(nx<0){degrees=-90;}
if(ny!=0){
    degrees=atan_radian(nx/ny);
    if(ny<0){degrees=degrees+180;}
}
`;
const side = `
sideword="아래쪽";
if(ny<0){sideword="위쪽";}
if(abs(nx)>abs(ny)){
    sideword="왼쪽"; if(nx<0){sideword="오른쪽";}
}
`;
const component = `
if(component=="x"){answer=nx;}
else{if(component=="y"){answer=ny;}else{${direction}answer=degrees;}}`;
function indexed(partner) {
    return `
    answer=${partner ? '"없음"' : '0'};
    if(index>=1 && index<=self.hits && floor(index)==index){
        p=index;
        ${readContact(partner)}
        ${partner ? 'answer=other;' : component}
    }
    return answer;`;
}
const special = screenTest(resize, shape);
function filtered(partner, numbered = false) {
    const query = `
    p=1;stop=self.hits;
    ${partner ? '' : 'if(stop>0 && self.single==4){stop=(size(self.first)-1)/self.stride;}'}
    while(p<=stop){
        ${readContact(partner)}
        ${partner ? '' : side}
        if(${partner ? 'other==target' : 'sideword==side'}){
            ${numbered ? 'n=n+1;if(n==index){' + component + 'p=stop;}' : 'answer=1;p=stop;'}
        }
        p=p+1;
    }`;
    const screen =
        'target=="mouse" || target=="wall" || target=="wall_right" || target=="wall_left" || target=="wall_up" || target=="wall_down"';
    return `
    ${numbered ? 'n=0;' : ''}
    answer=0;
    ${partner ? 'if(' + screen + '){' + special + '}else{' + query + '}' : query}
    return ${numbered ? 'answer' : 'answer==1'};`;
}
export const programs = {
    'physics-native-reset-size': `
        reset_scale_size();
        self.kx=self.birthx/host.frame_zoom;self.ky=self.birthy/host.frame_zoom;
        self.picture=0;`,
    'physics-native-change-size': scaleAdapter('change'),
    'physics-native-set-size': scaleAdapter('set'),
    'physics-native-stretch-size': scaleAdapter('stretch'),
    'publish': sample,
    seal: `
    if(cursor[1]+cursor[2]>0){
        ${carryRay}
        if(cursor[20]==cursor[1] && cursor[1]==cursor[2] && cursor[25]!=2){
            cursor[1]=0;cursor[20]=-1;cursor[7]=cursor[7]+1;
        }else{
        ${heldColumn}
        if(cursor[6]>=0){
        ${clearPoses}
        ${seal}
        ${carry}
        ${finishPair}
        ${settle}
        cursor[7]=cursor[7]+1;
        if(cursor[2]>1 && cursor[3]==0){
            done=0;sidepacket=0;
            ${slide}
            if(done==0){${isolated}}
            if(done==0){sidepacket=0;${solve}}
            ${finalizeSides}
        }
        }}
    }`,
    'commit': apply,
    // 첫 등록에서 이전 번호와 보류한 축을 덮어쓴다. 그 전까지는 부모의 표본과 접촉을 읽지 않는다.
    'spawn': `
// 새 복제본이 첫 수집 전에 다시 복제될 수 있다. 이미 보정한 원본 좌표는 자식에게도 이어 준다.
if(self.slot!=0 || self.ticket!=0 || self.before>=0){self.before=0;}
if(self.slot>0 && self.ticket!=0 && self.active==1 && self.solid==1 && self.sensor==0){
    prevslot=self.slot;
    if(prevslot<=length(tall)){
        ${spawnOrigin}
        if(belonged==owner){
        if(self.ticket<0){${oldPosition}}
        // 화면에서 보이는 남은 두 걸음과 이미 계산한 부모의 종점을 함께 검증한다.
        remaining=0;
        if(self.ticket<0 && cursor[25]==0 && abs(self.mid)==cursor[7]+1){
            remaining=1;if(self.mid>0){remaining=2;}
        }
        py=(self.homey-self.oy-host.frame_y-self.freey*remaining)*host.frame_zoom;
        if(abs(floor(py*100+0.5)/100-where.screenY)<0.00000001 || abs(py-where.screenY)<0.00000001){
            self.before=0-priorheight;
            if(self.ticket>0){
                floorstate=support[prevslot];separator=find(floorstate,"#");
                if(separator>0){
                    edgeend=find(floorstate,"~")-1;
                    if(edgeend<=separator){edgeend=size(floorstate);}
                    self.before=2*(parseFloat(cut(floorstate,separator+1,edgeend))-self.homey);
                }
            }
            px=(self.homex-self.ox-host.frame_x-self.freex*remaining)*host.frame_zoom;
            self.freey=where.y+self.oy;self.freex=where.x+self.ox;
            if(abs(floor(px*100+0.5)/100-where.screenX)>=0.00000001 && abs(px-where.screenX)>=0.00000001){
                self.homex=self.freex;
            }
        }
        }
    }
}
if(self.moving==1 && self.solid==1 && self.sensor==0){
    self.detail=3;
    if(self.before==0){self.freex=where.x+self.ox;self.freey=where.y+self.oy;}
}
self.mid=0;self.slot=0;self.hits=0;self.ticket=0;self.birthx=self.kx*host.frame_zoom;self.birthy=self.ky*host.frame_zoom;`,
    make_body: `self.moving=1;self.picture=0;
        if(cursor[25]==0){if(self.flight==0){self.flight=1;}}
        else{if(cursor[25]>0 && self.material==0){self.elastic=0.5;}}`,
    make_static: `if(self.moving!=0 || cursor[25]!=0){
        if(self.moving!=0){self.detail=0;}
        self.mid=0;if(self.flight==1){self.flight=0;}
        self.moving=0;self.active=0;
        if(self.slot<0){self.slot=0;}
    }
    self.vx=0;self.vy=0;`,
    set_gravity_direction: 'self.heading=gravity_direction;',
    set_gravity: 'self.gravity=gravity_value;',
    set_velocity: `self.vx=velocity_x;self.vy=velocity_y;
        if(cursor[25]==1){self.vx=self.vx*2/self.laststep;self.vy=self.vy*2/self.laststep;}`,
    apply_force: `if(cursor[25]==1){
        self.loadx=self.loadx+force_x;self.loady=self.loady+force_y;
    }else{
        if(cursor[25]==2){mass=self.rho/${liteGravity};}
        else{if(self.picture!=where.picture_index){${resize}} mass=self.rho*self.w*self.h;}
        if(mass>0){
            ax=force_x/mass;ay=force_y/mass;
            self.vx=self.vx+ax;self.vy=self.vy+ay;
            if(self.ticket>0 && self.active==1){
                self.fx=self.fx+ax;self.fy=self.fy+ay;
                if(find(self.held,"f")==0){self.held=join(self.held,"f");}
            }
        }
    }`,
    friction: 'self.resist=friction_value;',
    bounce: 'self.elastic=bounce_value;self.material=1;',
    set_density: 'self.rho=density_value;if(self.rho<=0){if(cursor[25]>0){self.rho=1;}else{self.rho=0;}}',
    get_speed: 'u=self.vx;v=self.vy;s=root(u*u+v*v);if(cursor[25]==1){s=s*self.laststep/2;}return s;',
    get_gravity: 'value=self.gravity;return value;',
    get_gravity_direction: 'value=self.heading;return value;',
    get_friction: 'value=self.resist;return value;',
    collision: 'count=self.hits;return count>0;',
    'set-velocity-axis': `v=velocity;if(cursor[25]==1){v=velocity*2/self.laststep;}
        if(axis=="x"){self.vx=v;}else{self.vy=v;}`,
    'set-physics-position': 'if(axis=="x"){locate_x(position);}else{locate_y(position);}self.detail=2;',
    'get-velocity-axis':
        'if(axis=="x"){value=self.vx;}else{value=self.vy;}if(cursor[25]==1){value=value*self.laststep/2;}return value;',
    set_collider_size: 'self.xsize=collider_width/100;self.ysize=collider_height/100;self.picture=0;',
    set_collider_offset: 'self.ox=offset_x;self.oy=offset_y;self.detail=2;',
    // 정지 표본의 모양과 응답까지 같으면 저장해 둔 경계를 다시 쓴다.
    'add-collider': `if(self.detail==1){
        if(self.moving!=0 || cursor[25]!=0){self.detail=2;}
        if(self.solid==0){self.solid=1;self.detail=2;}
        if(shape=="커스텀"){
            if(self.style!=1){self.style=1;self.detail=2;}
            if(self.selected!=shape_data){self.art=0;self.selected=shape_data;self.detail=2;}
        }else{if(shape=="원형"){
            if(self.style!=3){self.style=3;self.detail=2;}
        }else{if(self.style!=2){self.style=2;self.detail=2;}}}
        if(response=="트리거"){
            if(self.sensor==0){self.sensor=1;self.detail=2;}
        }else{if(self.sensor==1){self.sensor=0;self.detail=2;}}
    }else{
        self.flight=-1;self.solid=1;
        if(shape=="커스텀"){
            self.style=1;
            if(self.selected!=shape_data){self.art=0;self.selected=shape_data;}
        }else{if(shape=="원형"){self.style=3;}else{self.style=2;}}
        if(response=="트리거"){self.sensor=1;}else{self.sensor=0;}
    }`,
    'collider-fit-picture': 'self.picture=0;self.xsize=1;self.ysize=1;',
    'collider-fix-angle': 'self.lock=1;self.bearing=angle;',
    'collider-follow-angle': 'self.lock=0;',
    'collider-disable': 'self.solid=0;self.hits=0;self.detail=2;',
    'collider-enable': 'self.solid=1;',
    'collider-one-way': 'if(self.through==0){self.through=1;self.detail=2;}',
    'collider-step-assist': 'if(side=="좌우"){self.xstep=amount;}else{self.ystep=amount;}',
    'collider-contact-count': 'n=self.hits;return n;',
    'collider-contact-object': indexed(true),
    'collider-touching-object': filtered(true),
    'collider-touching-side': filtered(false),
    'collider-side-contact-direction': filtered(false, true),
    'collider-contact-direction': indexed(false),
    'collider-raycast-hit': cast(true),
    'collider-raycast-result': cast(false),
    'world-distance': worldDistance,
    'trace-ray': traceRay,
};
function scaleAdapter(mode) {
    return `
    before=where.size;
    if(cursor[26]==0){
        costume=where.picture_index;
        ${artwork}
        expected=(abs(pw*self.kx)+abs(ph*self.ky))*0.5*host.frame_zoom;
        if(abs(expected-before)<=0.050000001){before=expected;}
    }
    target=${mode === 'set' ? 'amount' : 'before+amount'};
    if(target<1){target=1;}
    ratio=1;
    if(before>0){ratio=target/before;}
    ${
        mode === 'stretch'
            ? `
        if(dimension=="WIDTH"){
            stretch_scale_size("WIDTH",amount);self.kx=self.kx*ratio;
        }else{
            stretch_scale_size("HEIGHT",amount);self.ky=self.ky*ratio;
        }`
            : `
        ${mode}_scale_size(amount);self.kx=self.kx*ratio;self.ky=self.ky*ratio;`
    }
    self.picture=0;`;
}
for (const id of ['make_static', 'add-collider']) {
    programs[id] += 'if(cursor[25]>0 && self.material==0){self.elastic=0.5;}';
}
// 비활성 상태와 일반 적분이 필요한 상태를 구분해야 다시 움직일 때도 설정이 유지된다.
for (const id of ['friction', 'set_gravity_direction']) {
    programs[id] += `
    if(self.style==0){
        if(self.heading==180 && self.resist<=0 && cursor[25]==0){self.flight=self.moving;}
        else{self.flight=-1;}
    }`;
}
for (const id of [
    'bounce',
    'set_density',
    'collider-enable',
    'collider-follow-angle',
    'collider-step-assist',
]) {
    programs[id] += 'self.detail=0;';
}
programs['collider-step-assist'] += `
self.settings=0;
if(self.xstep>0 || self.ystep>0){
    self.settings=join(join("!",cut(join(self.xstep,"|||||||||||||||||||||||||"),1,25)),cut(join(self.ystep,"|||||||||||||||||||||||||"),1,25));
}`;
programs['collider-fix-angle'] += 'self.detail=2;';
for (const id of ['apply_force', 'set_velocity', 'set-velocity-axis']) {
    programs[id] += 'if(self.moving==0){self.detail=2;}';
}
// 수집 뒤 사용자가 고친 축만 이전 결과에서 제외한다.
const hold = (token) => `if(find(self.held,"${token}")==0){self.held=join(self.held,"${token}");}`;
programs.set_velocity += `if(self.ticket>0 && self.active==1){${hold('a')}${hold('b')}}`;
programs['set-velocity-axis'] += `if(self.ticket>0 && self.active==1){
    if(axis=="x"){${hold('a')}}else{${hold('b')}}
}`;
programs['set-physics-position'] += `
if(self.slot==-1 || self.mid!=0){if(axis=="x"){self.freex=0;}else{self.freey=0;}}
if(self.ticket>0 && self.active==1){
    if(axis=="x"){${hold('x')}}else{${hold('y')}}
}`;
for (const id of ['apply_force', 'set_velocity', 'set-velocity-axis', 'set-physics-position']) {
    programs[id] = resolveFlight + programs[id];
}
