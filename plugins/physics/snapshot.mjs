// 수집 도중 덮어쓴 칸만 지난 장면의 좌표와 모양을 보관한다. 수집 중 비어 있는 접촉 칸을 쓴다.
const fields = { figure: 'otherf', wide: 'otherw', tall: 'otherh', turn: 'yaw', pxs: 'qx', pys: 'qy' };
const encode = (key) => 'cut(join(' + key + '[i],"|||||||||||||||||||||||||"),1,25)';
const data = ['"!"', ...Object.keys(fields).map(encode), 'who[i]'].reduce(
    (x, y) => 'join(' + x + ',' + y + ')',
);
const decode = Object.values(fields)
    .map((v, i) => v + '=parseFloat(cut(stored,' + (7 + 25 * i) + ',' + (31 + 25 * i) + '));')
    .join('\n');

export const lastSize = 'join(join("@",' + encode('wide') + '),' + encode('tall') + ')';
const previous = (key, source = 'stored') => {
    const i = Object.keys(fields).indexOf(key);
    if (i < 0) throw Error('SNAPSHOT_FIELD ' + key);
    return 'parseFloat(cut(' + source + ',' + (7 + 25 * i) + ',' + (31 + 25 * i) + '))';
};
// 앞 순번에 복제본이 끼어들면 같은 목록 칸이 이미 다른 몸체의 자료일 수 있다.
export const lastHeight = `
earlierh=0;
if(prevslot>0){if(prevslot<=cursor[2]){
    earlierh=tall[prevslot];
    if(prevslot<i && cursor[22]==1){
        stored=pending[prevslot];
        if(size(stored)>5){
            mark=cut(stored,6,6);
            if(mark=="!"){earlierh=${previous('tall')};}
            else if(mark=="@"){earlierh=parseFloat(cut(stored,32,56));}
        }
    }
}}`;
export const spawnOrigin = `
belonged=who[prevslot];priorheight=tall[prevslot];oldkind=0;
if(self.ticket<0 && prevslot<=cursor[1] && cursor[22]==1 && prevslot<=cursor[2]){
    stored=pending[prevslot];
    if(size(stored)>5){
        oldkind=cut(stored,6,6);
        if(oldkind=="@"){oldkind=0;priorheight=parseFloat(cut(stored,32,56));}
        else if(oldkind=="!"){
            belonged=cut(stored,157,size(stored));priorheight=${previous('tall')};
        }
    }
}`;
export const oldPosition = `
if(oldkind==0){self.homex=pxs[prevslot];self.homey=pys[prevslot];}
else if(oldkind=="?"){
    self.homex=parseFloat(cut(stored,7,31));self.homey=parseFloat(cut(stored,32,56));
}else{self.homex=${previous('pxs')};self.homey=${previous('pys')};}`;

const positionOnly = `
if(pxs[i]!=x || pys[i]!=y){
    prior=join(join("?",${encode('pxs')}),${encode('pys')});
    cursor[22]=1;
}`;
export const savePose = `
prior=0;
if(i<=cursor[2]){${positionOnly}}`;
// 같은 물체가 모양을 다시 설정했어도 네 항목이 그대로라면 지난 위치만 보존한다.
export const saveShape = `
prior=0;
if(i<=cursor[2]){
    if(self.before==i && figure[i]==shapeid && turn[i]==angle && wide[i]==width && tall[i]==height){
        ${positionOnly}
    }else{
        prior=${data};
        cursor[22]=1;
    }
}`;
export const saveMark = `
if(prior==0){pending[i]=ride;}else{pending[i]=join(10001+ride,prior);}`;
export const clearPoses = `
if(cursor[22]==1){
    i=1;
    while(i<=cursor[1]){
        if(size(pending[i])>5){pending[i]=parseFloat(cut(pending[i],1,5))-10001;}
        i=i+1;
    }
    cursor[22]=0;
}`;
// 짧은 경로에서도 목록 좌표는 계산이 끝난 종점이다. 내부 이동량은 각 물체가 나중에 적용한다.
export const settle = `
if(cursor[2]==1 || cursor[3]<0){
    i=1;
    while(i<=cursor[2]){
        if(mxs[i]!=0){pxs[i]=pxs[i]+mxs[i];}
        if(mys[i]!=0){pys[i]=pys[i]+mys[i];}
        i=i+1;
    }
}`;
const live = `
    otherf=figure[j];otherw=wide[j];otherh=tall[j];yaw=turn[j];
    rx=x-pxs[j];ry=y-pys[j];`;
export const pose = `
if(j>savedend){
    otherf=figure[j];otherw=wide[j];yaw=turn[j];rx=x-pxs[j];
}else{
    stored=pending[j];
    if(size(stored)>5){
        savedmode=cut(stored,6,6);
        if(savedmode=="@"){
            otherf=figure[j];otherw=parseFloat(cut(stored,7,31));otherh=parseFloat(cut(stored,32,56));
            yaw=turn[j];rx=x-pxs[j];ry=y-pys[j];
        }else if(savedmode=="?"){
            otherf=figure[j];otherw=wide[j];otherh=tall[j];yaw=turn[j];
            rx=x-parseFloat(cut(stored,7,31));ry=y-parseFloat(cut(stored,32,56));
        }else{
            ${decode}
            rx=x-qx;ry=y-qy;
        }
    }else{${live}}
}`;
// 현재 수집 중에 바뀐 번호의 상대 이름은 지난 표본에서 읽는다.
export const winner = `
targetid=who[which];
if(which<=savedend){
    stored=pending[which];
    if(size(stored)>5 && cut(stored,6,6)=="!"){targetid=cut(stored,157,size(stored));}
}
cursor[18]=targetid;`;
