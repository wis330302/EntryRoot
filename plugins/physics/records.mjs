// 충돌 대기열은 한 쌍당 한 행이다. 숫자 칸이 차면 뒤의 행만 고정 폭으로 묶는다.
const fields = { i: 4, j: 4, best: 25, extra: 25, nx: 25, ny: 25, targetv: 25 };
const width = Object.keys(fields).length;
const bytes = Object.values(fields).reduce((a, b) => a + b);
export const limit = 5000;
export const header = Array(26).fill(0);
header[8] = -1;
export const rows = 1 + Math.floor((limit - 2) / width);
const first = header.length;
// 계산 후 다른 표본을 잠시 보관해도 다음번 숫자 행의 마지막 칸까지 존재해야 한다.
export const reserveRows = `
if(cursor[2]>length(contacts)){
    capacity=2+floor((cursor[2]+${width - 3})/${width})*${width};
    while(length(contacts)<capacity){append(contacts,0);}
}`;
// 대기열과 같은 행 단위로 키워 다음 틱에도 마지막 행의 모든 칸이 존재한다.
export const reserveLine = `
baseid=2+(events-1)*${width};
capacity=baseid+floor((members*5+${width - 1})/${width})*${width};
room=0;
if(capacity<=${limit}){
    while(length(contacts)<capacity){append(contacts,0);}
    room=1;
}`;
const address = `
offset=p-${rows + 1};
page=floor(offset/cursor[6]);
start=(offset-page*cursor[6])*${bytes};
page=page+${first + 1};`;
const pack = (key, n = 25) => `cut(join(${key},"${'|'.repeat(n)}"),1,${n})`;
const concat = (items) => items.reduce((a, b) => `join(${a},${b})`);
const keys = Object.keys(fields);
const item = concat(keys.map((k) => pack(k, fields[k])));
// 첫 쌍은 작업 변수에 두어 충격이 하나면 숫자 목록을 늘리지 않는다.
export const rowIndex = (key) => key + '*' + width + '-' + (2 * width - 3);
const row = 'row=' + rowIndex('p') + ';';
const slot = (i) => (i ? 'row+' + i : 'row');
export const enqueue = `
events=events+1;p=events;
if(p==1){
    ${keys.map((k) => 'initial' + k + '=' + k + ';').join('\n')}
}else if(p<=${rows}){
    ${row}
    if(row>length(contacts)){
        ${keys.map((k) => 'append(contacts,' + k + ');').join('\n')}
    }else{
        ${keys.map((k, i) => 'contacts[' + slot(i) + ']=' + k + ';').join('\n')}
    }
}else{
    if(p==${rows + 1}){cursor[6]=64+floor(total*(total-1)/${2 * (limit - first)});}
    ${address}
    item=${item};
    if(start==0){
        if(page>length(cursor)){append(cursor,item);}
        else{cursor[page]=item;}
    }else{cursor[page]=join(cursor[page],item);}
}`;
function unpack() {
    let k = 0;
    return keys
        .map((key) => {
            const s = k + 1;
            k += fields[key];
            return key + '=parseFloat(cut(chunk,start+' + s + ',start+' + k + '));';
        })
        .join('\n');
}
export const release = `
if(events>${rows}){
    page=${first + 1};
    while(page<=length(cursor)){cursor[page]=0;page=page+1;}
}`;
export const dequeue = `
if(p==1){
    ${keys.map((k) => k + '=initial' + k + ';').join('\n')}
}else if(p<=${rows}){
    ${row}
    ${keys.map((k, i) => k + '=contacts[' + slot(i) + '];').join('\n')}
}else{
    ${address}
    chunk=cursor[page];${unpack()}
}`;

// 다음 수집에서 슬롯을 재사용해도 이전 조회는 그때의 상대와 법선을 읽는다.
function retain(index, peer, x, y, next = '') {
    return `
    history=pending[${index}];
    wanted=10000+${peer};off=size(history);unique=1;
    if(off>1){
        last=off-stride;
        other=parseFloat(cut(history,last+2,last+6));
        if(other==wanted){unique=0;}
        else if(other>wanted){
            lo=0;hi=(last-1)/stride;
            while(lo<hi){
                mid=floor((lo+hi)*0.5);last=1+mid*stride;
                other=parseFloat(cut(history,last+2,last+6));
                if(other==wanted){unique=0;lo=hi;}
                else{if(other<wanted){lo=mid+1;}else{hi=mid;}}
            }
            off=1+lo*stride;
        }
    }
    if(unique==1){
        tag=join("@",wanted);name=who[${peer}];
        stamp=${concat(['tag', pack(x), pack(y), '10000+size(name)', 'cut(join(name,pad),1,spanid)'])};
        if(off==size(history)){pending[${index}]=join(history,stamp);}
        else{pending[${index}]=join(join(cut(history,1,off),stamp),cut(history,off+1,size(history)));}
        tally=tally+1;
        ${next}
    }`;
}
// 양쪽 접촉은 함께 넣는다. 첫 쪽에 있으면 상대 목록에서도 이미 찾은 쌍이다.
export const remember = `
if(spanid>4 || find(pending[i],join("@",10000+j))==0){
    ${retain('i', 'j', 'nx', 'ny', retain('j', 'i', '0-nx', '0-ny'))}
}`;
export const readContact = (partner) => `
    if(self.single<0){
        ${
            partner
                ? 'other=self.peer;'
                : `
        if(self.single==-1 || self.single==-4){nx=0;ny=self.first;}
        else{nx=self.first;ny=0;}`
        }
    }else{
        offset=1+(p-1)*self.stride;
        history=self.first;
        if(self.single==2){
            ${
                partner
                    ? `
            nchar=parseFloat(cut(history,offset+2,offset+6))-10000;
            other=cut(history,offset+7,offset+6+nchar);`
                    : `
            axis=cut(history,offset+1,offset+1);
            nx=0;ny=0;
            if(axis=="L"){nx=-1;}if(axis=="R"){nx=1;}
            if(axis=="D"){ny=-1;}if(axis=="U"){ny=1;}`
            }
        }else{
        ${
            partner
                ? `
        nchar=parseFloat(cut(history,offset+57,offset+61))-10000;
        other=cut(history,offset+62,offset+61+nchar);`
                : `
        nx=parseFloat(cut(history,offset+7,offset+31));
        ny=parseFloat(cut(history,offset+32,offset+56));`
        }
        }
    }`;

// 같은 지형의 두 면은 방향 질문에서만 따로 읽는다. 상대 번호와 첫 법선의 순서는 유지한다.
export const storeSide = `
    sidepacket=join(sidepacket,${concat(['10000+i', '10000+j', pack('secondx'), pack('secondy')])});
`;
function attachSide(id, x, y) {
    return `
    rowtext=pending[${id}];
    if(size(rowtext)>1){
        if(cut(rowtext,1,1)!="!"){
            head=10000+(size(rowtext)-1)/stride;
            rowtext=join(join("!",head),cut(rowtext,2,size(rowtext)));
        }
        suffix=${concat(['"~00000"', pack(x), pack(y), '"00000"', 'cut(pad,1,spanid)'])};
        pending[${id}]=join(rowtext,suffix);
    }`;
}
// 기본 행을 모두 정렬한 후에만 방향 전용 행을 붙인다.
export const finalizeSides = `
if(sidepacket!=0 && cursor[3]>0 && cursor[5]==0){
    cursor[5]=4;stride=cursor[4];ptr=2;
    while(ptr<size(sidepacket)){
        j=parseFloat(cut(sidepacket,ptr+5,ptr+9))-10000;
        i=parseFloat(cut(sidepacket,ptr,ptr+4))-10000;
        nx=parseFloat(cut(sidepacket,ptr+10,ptr+34));
        ny=parseFloat(cut(sidepacket,ptr+35,ptr+59));
        ${attachSide('i', 'nx', 'ny')}
        ${attachSide('j', '0-nx', '0-ny')}
        ptr=ptr+60;
    }
}`;
