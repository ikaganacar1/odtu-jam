import * as T from './vendor/three.module.js';

const specs = {
  yusufcuk:{colors:['#48467d','#6b6aa8'],head:[1111,445,50,50], thorax:[1108,622,60,138],
    tail:[[1098,792,31,39],[1097,845,31,43],[1093,903,29,44],[1089,963,26,43],[1086,1022,24,42],[1082,1076,21,40],[1080,1127,18,37],[1080,1173,15,37]],
    feelers:[[[1084,409],[1064,342],[1028,309],[990,313],[968,354],[988,390],[1011,385],[1021,369],[1005,352]],[[1132,412],[1160,345],[1202,307],[1239,304],[1272,334],[1264,364],[1237,389],[1215,369],[1216,348],[1232,351]]]},
  kelebek:{colors:['#a57520','#cc9b36'],head:[1077,543,34,55],thorax:[1068,670,33,132],
    tail:[[1059,814,23,90],[1051,931,16,74],[1047,1019,10,67]],
    feelers:[[[1060,508],[1026,410],[995,330],[957,300],[925,318],[916,358],[932,385],[950,382],[965,364],[947,350]],[[1091,510],[1133,422],[1184,345],[1224,320],[1253,333],[1257,370],[1230,396],[1208,385],[1205,361],[1220,354]]]},
};

const loader = new T.TextureLoader();
const dimensions = fetch(new URL('art/insects/dimensions.json',import.meta.url)).then(response => response.json());
const sphere = new T.SphereGeometry(1,20,14);

export async function makeInsect(name) {
  const spec=specs[name];
  const {origin,span,wings}=(await dimensions)[name];
  const root=new T.Group();
  const unit=2.6/span;
  const toX=x=>(x-origin[0])*unit;
  const toZ=y=>(y-origin[1])*unit;
  const skin=new T.MeshStandardMaterial({color:spec.colors[0],roughness:.64});
  const raised=new T.MeshStandardMaterial({color:spec.colors[1],roughness:.70});
  function segment([x,y,w,h],material,thickness){
    const m=new T.Mesh(sphere,material);
    m.position.set(toX(x),.018,toZ(y));m.scale.set(w*unit,thickness,h*unit);root.add(m);
  }
  segment(spec.thorax,skin,name==='yusufcuk'?.093:.071);
  segment(spec.head,skin,name==='yusufcuk'?.072:.052);
  for(const [i,part] of spec.tail.entries()) segment(part,i%2?skin:raised,(name==='yusufcuk'?.044:.035)*Math.max(.35,1-i*.075));
  for(const points of spec.feelers){
    const curve=new T.CatmullRomCurve3(points.map(([x,y],i)=>new T.Vector3(toX(x),.035+Math.sin(i*.35)*.035,toZ(y))));
    root.add(new T.Mesh(new T.TubeGeometry(curve,30,.008,6,false),skin));
  }
  const hinges=await Promise.all(wings.map(async({box,pivot},i)=>{
    const texture=await loader.loadAsync(new URL('art/insects/'+name+'-'+i+'.webp',import.meta.url).href);
    texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
    const material=new T.MeshBasicMaterial({map:texture,alphaTest:.40,side:T.DoubleSide});
    const hinge=new T.Group();hinge.position.set(toX(pivot[0]),i%2===0?.028:.012,toZ(pivot[1]));
    const geometry=new T.PlaneGeometry(1,1,16,12);
    const positions=geometry.attributes.position, uv=geometry.attributes.uv;
    for(let v=0;v<positions.count;v++){
      const x=box[0]+uv.getX(v)*(box[2]-box[0])-pivot[0];
      const z=box[1]+(1-uv.getY(v))*(box[3]-box[1])-pivot[1];
      const length=Math.abs(x)*unit;
      const camber=.035*Math.sin(Math.min(1,length/1.22)*Math.PI)-.028*length*length;
      positions.setXYZ(v,x*unit,camber+.016*Math.sin(uv.getY(v)*Math.PI)*length,z*unit);
    }
    geometry.computeVertexNormals();
    hinge.add(new T.Mesh(geometry,material));root.add(hinge);
    hinge.userData.wing=i;
    return hinge;
  }));
  root.userData.species=name;
  return root;
}

function randomPoint(radius) {
  const a=Math.random()*Math.PI*2;
  const r=Math.sqrt(Math.random())*radius;
  return new T.Vector3(Math.cos(a)*r,0,Math.sin(a)*r);
}

let templates;
export async function makeWildlife(radius, highPoint) {
  if(!templates)templates=Promise.all(['yusufcuk','kelebek'].map(makeInsect));
  const models=await templates;
  const flock=new T.Group(), flyers=[];
  for(const original of models) {
    const species=original.userData.species;
    const tiers=[0,0,0,0,1,1,1,2,2,2];
    for(let i=tiers.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [tiers[i],tiers[j]]=[tiers[j],tiers[i]];
    }
    for(const tier of tiers) {
      const model=original.clone(true);
      model.scale.setScalar(.48+Math.random()*.16);
      model.position.copy(randomPoint(radius*.94));
      flock.add(model);
      flyers.push({
        model, species, tier, phase:Math.random()*Math.PI*2,
        altitude:(species==='kelebek' ? 2.4 : highPoint+3.45)+tier*.56+Math.random()*.12,
        target:randomPoint(radius*.95),
        velocity:new T.Vector3(), wings:model.children.filter(c=>c.userData.wing!==undefined),
        speed:(species==='kelebek'?2.5:4.1)+Math.random()*2.3,
      });
    }
  }
  flock.userData.flyers=flyers;
  const desired=new T.Vector3();
  flock.userData.update=(dt,time,camera,groundHeight)=>{
    const step=Math.min(.08,dt);
    for(const bird of flyers){
      const {model,velocity,speed,phase,altitude}=bird;
      desired.copy(bird.target).sub(model.position);desired.y=0;
      if(desired.lengthSq()<18)bird.target.copy(randomPoint(radius*.95));
      else desired.normalize().multiplyScalar(speed);
      velocity.lerp(desired,1-Math.exp(-step*1.6));
      model.position.addScaledVector(velocity,step);
      const floor=bird.species==='kelebek' ? groundHeight(model.position.x, model.position.z) : 0;
      const desiredHeight=floor+altitude+Math.sin(time*1.7+phase)*.16;
      model.position.y=model.position.y===0 ? desiredHeight : T.MathUtils.damp(model.position.y,desiredHeight,4,step);
      model.rotation.y=Math.atan2(-velocity.x,-velocity.z);
      model.rotation.z=Math.sin(time*1.25+phase)*.14;
      model.visible=model.position.distanceToSquared(camera)<76**2;
      if(!model.visible)continue;
      const butterfly=bird.species==='kelebek';
      const cycle=time*(butterfly?4.1:9.5)*Math.PI*2+phase;
      for(const wing of bird.wings){
        const i=wing.userData.wing;
        const sweep=Math.sin(cycle-(i%2)*(butterfly?.19:.68));
        wing.rotation.z=(i<2?-1:1)*(butterfly?.32+.70*sweep:.05+.43*sweep);
      }
    }
  };
  return flock;
}
