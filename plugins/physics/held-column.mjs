// 음수는 직전 갱신에서 단일 바닥에 놓인 열의 시작 행이다. 이전 위치가 바뀌었으면 일반 판정으로 돌아간다.
export const heldColumn = `
if(cursor[6]<0){
    begin=0-cursor[6];cursor[6]=0;
    if(cursor[1]==cursor[2] && cursor[20]==1 && cursor[22]==0 && cursor[19]==0 && cursor[25]==0){
        total=cursor[1];members=total-1;finish=begin+members-1;
        fixed=1;if(begin==1){fixed=total;}
        unitspan=tall[begin];radius=members*unitspan*0.5;
        midy=pys[fixed]+tall[fixed]*0.5+radius;
        x=pxs[begin];dx=mxs[begin];dy=mys[begin];vx=speedx[begin];vy=speedy[begin];
        valid=0;
        if(dx!=0 && dy<=0 && vy<=0 && pys[begin]-(radius-unitspan*0.5)==midy &&
           abs(x-pxs[fixed])+abs(dx)+wide[begin]*0.5<wide[fixed]*0.5-0.00000001 &&
           abs(x)+abs(pys[begin])+2*radius+abs(dx)+abs(dy)<10000000){
            valid=1;i=begin;
            while(i<=finish && valid==1){
                if(mxs[i]!=dx || mys[i]!=dy || speedx[i]!=vx || speedy[i]!=vy ||
                    pys[i]!=midy+(finish+begin-2*i)*unitspan*0.5){valid=0;}
                i=i+1;
            }
        }
        if(valid==1){
            name=who[begin];partner=who[fixed];
            label=join(10000+size(name),cut(join(name,"0000"),1,4));
            low=join("D",label);high=join("U",label);
            floorname=join("U",join(10000+size(partner),cut(join(partner,"0000"),1,4)));
            pending[fixed]=join(0,low);
            middle=join(0,join(low,high));start=join(0,high);
            if(fixed==1){end=join(0,join(floorname,low));}else{end=join(0,join(low,floorname));}
            x=x+dx;i=begin;
            while(i<=finish){
                pxs[i]=x;mxs[i]=0;mys[i]=0;
                if(vy<0){speedy[i]=0;}
                if(i==begin){pending[i]=start;}
                else if(i==finish){pending[i]=end;}else{pending[i]=middle;}
                i=i+1;
            }
            cursor[1]=0;cursor[3]=members*2;cursor[5]=2;cursor[6]=0-begin;cursor[7]=cursor[7]+1;cursor[8]=0;
        }
    }
}`;
