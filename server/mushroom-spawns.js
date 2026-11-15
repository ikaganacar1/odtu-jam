const C = require('../shared/constants');

class MushroomSpawns {
  constructor(game) {
    this.game = game;
    this.deck = [];
    this.lastType = null;
    this.lastWasCenter = true;
    this.rush = false;
  }

  start(now) {
    this.opensAt = now + 2000;
    this.centerAt = now + this.centerInterval();
    this.secondAt = this.opensAt + this.secondInterval();
    this.nextBurstAt=this.opensAt;
  }

  centerInterval() {
    return 1000 * C.HOT_FACTOR / Math.sqrt(Math.max(1,this.game.playerCount)) / (this.rush ? C.RUSH_MULT : 1);
  }

  secondInterval() {
    return this.rush ? 650 : 3200 + Math.random()*5800;
  }

  nextType() {
    if (!this.deck.length) {
      const deck = Object.keys(C.MUSHROOMS);
      for (let i=deck.length-1;i>0;i--) {
        const j=Math.floor(Math.random()*(i+1));
        [deck[i],deck[j]]=[deck[j],deck[i]];
      }
      // Keep the boundary between decks from repeating an item.
      if (deck[0]===this.lastType && deck.length>1) [deck[0],deck[1]]=[deck[1],deck[0]];
      this.deck=deck;
    }
    this.lastType=this.deck.shift();
    return this.lastType;
  }

  fieldCount() {
    let count=this.game.mushrooms.size;
    for(const player of this.game.players.values()) if(player.carrying)count++;
    return count;
  }

  reserveStealSlot() {
    if (this.fieldCount()<(this.rush?6:2)) return true;
    const ground=this.game.mushrooms.keys().next();
    if(ground.done)return false;
    this.game.mushrooms.delete(ground.value);
    return true;
  }

  tick(now) {
    const game=this.game;
    if(game.ended || now<this.opensAt)return;
    if(!this.rush && game.endsAt-now<=C.RUSH_SECONDS*1000){
      this.rush=true;
      this.centerAt=now+Math.max(0,this.centerAt-now)/C.RUSH_MULT;
      this.secondAt=Math.min(this.secondAt,now+this.secondInterval());
      game.emitEvent({kind:'rush'});
    }
    const count=this.fieldCount();
    const limit=this.rush?6:2;
    if(count>=limit || (this.rush ? now<this.nextBurstAt : count===1 && now<this.secondAt))return;
    const centerCount=[...game.mushrooms.values()].filter(m=>Math.hypot(m.x,m.y)<C.HOT_RADIUS).length;
    const center=now>=this.centerAt && !this.lastWasCenter && centerCount<C.HOT_MAX;
    const location=this.location(center);
    if(!location)return;
    const [x,y]=location;
    game.addGroundMushroom(this.nextType(),x,y,center);
    game.emitEvent({kind:'spawn',x,y,hot:center});
    this.lastWasCenter=center;
    if(center){this.centerAt=now+this.centerInterval();game.emitEvent({kind:'hot'});}
    if(this.rush)this.nextBurstAt=now+360;
    else if(count===0)this.secondAt=now+this.secondInterval();
  }

  location(center) {
    const game=this.game;
    const minimum=center?0:C.HOT_RADIUS+110;
    const maximum=center?C.HOT_RADIUS-40:game.mapRadius*.70;
    for(let attempt=0;attempt<100;attempt++){
      const radius=Math.sqrt(minimum**2+Math.random()*(maximum**2-minimum**2));
      const angle=Math.random()*Math.PI*2;
      const x=Math.round(Math.cos(angle)*radius),y=Math.round(Math.sin(angle)*radius);
      if(game.crates.some(c=>Math.hypot(c.x-x,c.y-y)<C.SPAWN_CRATE_CLEARANCE))continue;
      if([...game.bushes,...game.muds].some(o=>Math.hypot(o.x-x,o.y-y)<o.r+25))continue;
      if([...game.mushrooms.values()].some(m=>Math.hypot(m.x-x,m.y-y)<115))continue;
      return [x,y];
    }
    return null;
  }
}
module.exports=MushroomSpawns;
