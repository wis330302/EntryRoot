import { boundRange } from './extent.mjs';
import { reserveLine } from './records.mjs';

// 한 줄로 묶을 수 없는 상자들은 축에 수직인 구간이 겹칠 때만 제약을 만든다.
const axisRead = (key, z, c, w, h) => `
if(sideways==1){
    ${z}=pxs[${key}];${c}=pys[${key}];${w}=wide[${key}]*0.5;${h}=tall[${key}]*0.5;
}else{
    ${z}=pys[${key}];${c}=pxs[${key}];${w}=tall[${key}]*0.5;${h}=wide[${key}]*0.5;
}`;
const axisBody = axisRead('i', 'zi', 'ci', 'wi', 'hi');
const axisPeer = axisRead('j', 'zj', 'cj', 'wj', 'hj');
const boxesOnly = (idx) => 'masses[' + idx + ']>0 && figure[' + idx + ']==2 && turn[' + idx + ']==0';
const detect = `
sideways=-1;members=0;i=1;
while(i<=total){
    if(${boxesOnly('i')}){
        members=members+1;
        if(sideways<0){
            j=i+1;
            while(j<=total && sideways<0){
                if(${boxesOnly('j')}){
                    excessx=(wide[i]+wide[j])*0.5-abs(pxs[i]-pxs[j]);
                    if(excessx>0.00000001){
                        excessy=(tall[i]+tall[j])*0.5-abs(pys[i]-pys[j]);
                        if(excessy>0.00000001){
                            sideways=0;if(excessx<excessy){sideways=1;}
                        }
                    }
                }
                j=j+1;
            }
        }
    }
    i=i+1;
}`;
// 고정 면을 벗어나는 이동은 허용하지 않는다. 회전하거나 빈 곳이 있는 형상은 외접 영역까지만 쓴다.
const constrain = `
k=1;
while(k<=total){
    if(masses[k]>=0 && figure[k]!=0 && (masses[k]==0 || figure[k]!=2 || turn[k]!=0)){
        boundtype=abs(figure[k]);
        ${boundRange}
        if(sideways==1){zk=pxs[k];ck=pys[k];wk=boundx;hk=boundy;}
        else{zk=pys[k];ck=pxs[k];wk=boundy;hk=boundx;}
        if(abs(ci-ck)<hi+hk-0.00000001 && highend>zk-wk-wi && lowend<zk+wk+wi){
            if(zi>=zk+wk+wi-0.00000001){
                if(figure[k]>0 || sideways==0){
                    u=(zk+wk+wi-lowend)/interval;
                    if(u>amin){amin=u;}
                }
            }else if(figure[k]>0){
                if(zi<=zk-wk-wi+0.00000001){
                    u=(zk-wk-wi-lowend)/interval;
                    if(u<amax){amax=u;}
                }else{
                    u=(zi-lowend)/interval;
                    if(u>amin){amin=u;}
                    if(u<amax){amax=u;}
                }
            }
        }
    }
    k=k+1;
}`;
// 오름차순에서 오른쪽, 역순에서 왼쪽으로만 민 해는 각각 유효하다. 연결된 묶음마다 질량 중심을 보존하는 비율을 택한다.
const projectGroups = `
events=1;${reserveLine}
if(room==0){cursor[8]=2;}
if(room==1){
    lo=baseid+members;hiaddr=lo+members;color=hiaddr+members;mixaddr=color+members;
    i=1;placed=0;
    while(i<=total){
        if(${boxesOnly('i')}){
            zi=pxs[i];if(sideways==0){zi=pys[i];}
            q=placed;shift=1;
            while(q>0 && shift==1){
                j=contacts[baseid+q];
                zj=pxs[j];if(sideways==0){zj=pys[j];}
                if(zj>zi){contacts[baseid+q+1]=j;q=q-1;}
                else{shift=0;}
            }
            contacts[baseid+q+1]=i;placed=placed+1;
        }
        i=i+1;
    }
    mixed=0;n=members;
    while(n>0){
        i=contacts[baseid+n];${axisBody}
        edge=zi;
        q=n+1;
        while(q<=members){
            j=contacts[baseid+q];${axisPeer}
            crossing=hi+hj-abs(ci-cj);
            if(crossing>0.00000001){
                if(second==0 && wi+wj+zi-zj>crossing+0.00000001){mixed=1;}
                else{
                    bound=contacts[lo+q]-wi-wj;
                    if(bound<edge){edge=bound;}
                }
            }
            q=q+1;
        }
        contacts[lo+n]=edge;n=n-1;
    }
    n=1;
    while(n<=members){
        i=contacts[baseid+n];${axisBody}
        edge=zi;lowend=contacts[lo+n];component=n;
        q=1;
        while(q<n){
            j=contacts[baseid+q];${axisPeer}
            crossing=hi+hj-abs(ci-cj);
            if(crossing>0.00000001 && (mixed==0 || wi+wj+zj-zi<=crossing+0.00000001)){
                bound=contacts[hiaddr+q]+wi+wj;
                if(bound>edge){edge=bound;}
                if(bound>lowend+0.00000001){
                    group=contacts[color+q];
                    if(component!=group){
                        if(component!=n){
                            k=1;
                            while(k<n){
                                if(contacts[color+k]==component){contacts[color+k]=group;}
                                k=k+1;
                            }
                        }
                        component=group;
                    }
                }
            }
            q=q+1;
        }
        contacts[hiaddr+n]=edge;contacts[color+n]=component;n=n+1;
    }
    n=1;
    while(n<=members){
        if(contacts[color+n]==n){
            numerator=0;denominator=0;amin=0;amax=1;q=1;
            while(q<=members){
                if(contacts[color+q]==n){
                    lowend=contacts[lo+q];highend=contacts[hiaddr+q];interval=highend-lowend;
                    if(interval>0.00000001){
                        i=contacts[baseid+q];${axisBody}
                        weight=masses[i];
                        numerator=numerator+(zi-lowend)*weight;denominator=denominator+interval*weight;
                        ${constrain}
                    }
                }
                q=q+1;
            }
            alpha=-1;
            if(denominator>0 && amin<=amax+0.0000000001){
                alpha=numerator/denominator;
                if(alpha<amin){alpha=amin;}
                if(alpha>amax){alpha=amax;}
            }
            contacts[mixaddr+n]=alpha;
        }
        n=n+1;
    }
    n=1;
    while(n<=members){
        alpha=contacts[mixaddr+contacts[color+n]];
        if(alpha>=0){
            i=contacts[baseid+n];lowend=contacts[lo+n];highend=contacts[hiaddr+n];
            zi=lowend+alpha*(highend-lowend);
            if(sideways==1){pxs[i]=zi;}else{pys[i]=zi;}
        }
        n=n+1;
    }
}`;
// 첫 축의 제약만으로 풀리지 않아도 남은 이동이나 다음 축이 겹침을 없앨 수 있다.
// 마지막 보정 뒤에 실제로 겹치는 상자가 남았을 때만 압착을 기록한다.
export const balance = `
if(refine==1 && (again==0 || recheck==1)){
    query=1;
    while(query>0){
        ${detect}
        if(sideways<0){query=0;}
        else if(query==2){cursor[8]=2;query=0;}
        else{
            second=0;projecting=1;
            while(projecting==1){
                projecting=0;mixed=0;
                ${projectGroups}
                if(mixed==1 && second==0){sideways=1-sideways;second=1;projecting=1;}
            }
            query=0;if(again==0){query=2;}
        }
    }
}`;
