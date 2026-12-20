// 이웃끼리만 맞닿고 모두 같은 받침 위에 있는 열은 바닥부터 위까지 같은 변위를 가진다.
// 먼저 열 전체를 확인한 뒤 위치를 바꿔 중간에서 조건이 깨지면 원래 자료를 계속 쓴다.
const column = `
n=cursor[2];
if(n>2 && (masses[1]==0 || masses[n]==0)){
    floorid=1;dir=1;
    if(masses[n]==0){floorid=n;dir=-1;}
    rootx=speedx[floorid];rooty=speedy[floorid];riding=cursor[19];
    if(abs(figure[floorid])==2 && turn[floorid]==0 && rebound[floorid]==0 &&
       mxs[floorid]==0 && mys[floorid]==0 &&
       ((riding==0 && rootx==0 && rooty==0) || pending[floorid]==floorid)){
        valid=1;lowx=pxs[floorid]-rootx;lowy=pys[floorid]-rooty;
        pad="0000";spanid=4;
        if(size(who[floorid])>4){pad=who[floorid];spanid=size(pad);}
        k=1;j=floorid;i=floorid+dir;
        while(k<n && valid==1){
            if(masses[i]>0 && figure[i]==2 && turn[i]==0 && rebound[i]==0 &&
               mxs[i]==0 && mys[i]<=0 && speedy[i]<=0 && (riding==0 || pending[i]==-1) &&
               abs(pxs[i]-lowx)*2<wide[j]+wide[i] &&
               abs(pys[i]-lowy-(tall[i]+tall[j])*0.5)<0.00000001){
                if(size(who[i])>spanid){pad=who[i];spanid=size(pad);}
                lowx=pxs[i];lowy=pys[i];j=i;i=i+dir;k=k+1;
            }else{valid=0;}
        }
        if(valid==1){
            prev="U";next="D";
            if(dir<0){prev="D";next="U";}
            i=1;
            while(i<=n){
                name=who[i];
                support[i]=join(10000+size(name),cut(join(name,pad),1,spanid));
                if(i!=floorid){
                    if(riding==1){pxs[i]=pxs[i]+rootx;pys[i]=pys[i]+rooty;}
                    speedy[i]=0;
                }
                i=i+1;
            }
            speedx[floorid]=0;speedy[floorid]=0;
            i=1;
            while(i<=n){
                history=0;
                if(i>1){history=join(history,join(prev,support[i-1]));}
                if(i<n){history=join(history,join(next,support[i+1]));}
                pending[i]=history;i=i+1;
            }
            cursor[3]=(n-1)*2;cursor[4]=spanid+6;cursor[5]=2;cursor[19]=0;
        }
    }
}`;

// 직전 윗면에 계속 닿아 있는 물체만 받침 변위를 한 번 물려받는다.
// 순간 위치 지정은 받침 이력을 지우며, 연쇄 전달 중에는 각 몸체가 처음 찾은 받침만 쓴다.
export const carry = `
cursor[8]=0;
${column}
if(cursor[19]==1){
    again=1;
    while(again==1){
        again=0;i=1;
        while(i<=cursor[2]){
            if(masses[i]>0 && pending[i]==-1 && figure[i]==2 && turn[i]==0 && mys[i]<=0){
                j=1;
                while(j<=cursor[2]){
                    if(pending[j]>0){
                        k=pending[j];
                        x=pxs[j];y=pys[j];
                        if(k==j){x=x-speedx[k];y=y-speedy[k];}
                        if(abs(pys[i]-y-(tall[i]+tall[j])*0.5)<0.00000001 &&
                           abs(pxs[i]-x)*2<wide[i]+wide[j]){
                            pending[i]=k;
                            mxs[i]=mxs[i]+speedx[k];mys[i]=mys[i]+speedy[k];
                            j=cursor[2];again=1;
                        }
                    }
                    j=j+1;
                }
            }
            i=i+1;
        }
    }
    i=1;
    while(i<=cursor[2]){
        if(pending[i]==i){
            j=1;used=0;
            while(j<=cursor[2]){
                if(j!=i && pending[j]==i){used=1;j=cursor[2];}
                j=j+1;
            }
            if(used==1){
                pxs[i]=pxs[i]-speedx[i];pys[i]=pys[i]-speedy[i];
                mxs[i]=speedx[i];mys[i]=speedy[i];
            }
            speedx[i]=0;speedy[i]=0;
        }
        i=i+1;
    }
    i=1;
    while(i<=cursor[2]){pending[i]=0;i=i+1;}
    cursor[19]=0;cursor[3]=0;
}`;

// 같은 면의 보정은 앞선 접촉이 남긴 침투량만 적용한다.
// 양쪽 간격의 합이 음수인 협착은 양쪽 제약의 중간에 멈추고 외부 벽 위치는 유지한다.
export const correct = `
if(extra>0.00000001 && passno==1 && axial==1 && figure[i]==2 && figure[j]==2 &&
   turn[i]==0 && turn[j]==0){
    if(nx!=0){extra=(wide[i]+wide[j])*0.5-(pxs[i]-pxs[j])*nx;}
    else{extra=(tall[i]+tall[j])*0.5-(pys[i]-pys[j])*ny;}
    if(extra>0.00000001 && freea+freeb==0 && ma+mb>0){
        if(ma>0){pxs[i]=pxs[i]+nx*extra*0.5;pys[i]=pys[i]+ny*extra*0.5;}
        else{pxs[j]=pxs[j]-nx*extra*0.5;pys[j]=pys[j]-ny*extra*0.5;}
        cursor[8]=2;changed=1;recheck=0;
    }
}`;
