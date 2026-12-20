// 마우스와 무대 벽은 화면 좌표다. 그림의 중심에서 벗어난 윤곽도 실제 끝점으로 판정한다.
const cursorPoint = `
px=u/(2*halfw);py=v/(2*halfh);winding=0;
r=cell(catalog,shapeid,1);rend=cell(catalog,shapeid,2);
while(r<rend){
    if(cell(book,r,2)<px || cell(book,r,3)>py || cell(book,r,4)<py){
        r=cell(book,r,5);
    }else{
        if(cell(book,r,6)==1){
            ex=cell(book,r,9);ey=cell(book,r,10);
            ux=px-cell(book,r,7);uy=py-cell(book,r,8);
            cross=ux*ey-uy*ex;
            if(uy>=0 && uy<ey && cross<0){winding=winding+1;}
            if(uy<0 && uy>=ey && cross>0){winding=winding-1;}
            dot=ux*ex+uy*ey;
            if(abs(cross)<=0.000000000001 && dot>=0 && dot<=ex*ex+ey*ey){answer=1;r=rend;}
        }
        r=r+1;
    }
}
if(winding!=0){answer=1;}`;
const limits = `
r=cell(catalog,shapeid,1);
if(c==1 && s==0){
    xmin=ax+2*halfw*cell(book,r,1);xmax=ax+2*halfw*cell(book,r,2);
    ymin=ay+2*halfh*cell(book,r,3);ymax=ay+2*halfh*cell(book,r,4);
}else{
    rend=cell(catalog,shapeid,2);first=1;xmin=0;xmax=0;ymin=0;ymax=0;
    while(r<rend){
        if(cell(book,r,6)==1){
            u=cell(book,r,7)*2*halfw;v=cell(book,r,8)*2*halfh;
            xx=ax+u*c+v*s;yy=ay+v*c-u*s;
            if(first==1 || xx<xmin){xmin=xx;}
            if(first==1 || xx>xmax){xmax=xx;}
            if(first==1 || yy<ymin){ymin=yy;}
            if(first==1 || yy>ymax){ymax=yy;}
            first=0;
        }
        r=r+1;
    }
}`;
export function screenTest(resize, shape) {
    return `
if(self.solid==1){
    if(self.picture!=where.picture_index){${resize}}
    ${shape}
    if(shapeid>0 && host.frame_zoom>0){
        ax=where.screenX+self.ox*host.frame_zoom;
        ay=where.screenY+self.oy*host.frame_zoom;
        halfw=self.w*host.frame_zoom*0.5;halfh=self.h*host.frame_zoom*0.5;
        angle=self.bearing;
        if(self.lock==0){angle=where.rotation;}
        c=cos(angle);s=sin(angle);
        if(target=="mouse"){
            dx=mouse("x")-ax;dy=mouse("y")-ay;
            u=dx*c-dy*s;v=dx*s+dy*c;
            if(shapeid>3){${cursorPoint}}else{
                if(shapeid==3){
                    if(u*u/(halfw*halfw)+v*v/(halfh*halfh)<=1){answer=1;}
                }else{if(abs(u)<=halfw && abs(v)<=halfh){answer=1;}}
            }
        }else{
            if(shapeid>3){${limits}}else{
                extentx=abs(c)*halfw+abs(s)*halfh;extenty=abs(s)*halfw+abs(c)*halfh;
                if(shapeid==3){
                    extentx=root(c*c*halfw*halfw+s*s*halfh*halfh);
                    extenty=root(s*s*halfw*halfw+c*c*halfh*halfh);
                }
                xmin=ax-extentx;xmax=ax+extentx;ymin=ay-extenty;ymax=ay+extenty;
            }
            if(((target=="wall_right" || target=="wall") && xmax>=240) ||
               ((target=="wall_left" || target=="wall") && xmin<=-240) ||
               ((target=="wall_up" || target=="wall") && ymax>=135) ||
               ((target=="wall_down" || target=="wall") && ymin<=-135)){answer=1;}
        }
    }
}`;
}
