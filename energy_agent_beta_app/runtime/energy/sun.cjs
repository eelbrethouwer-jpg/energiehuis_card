'use strict';
// Zonshoogte midden in Nederland, op een halve graad. Alleen om een omvormer die 's nachts zwijgt als 0 te mogen lezen; overdag blijft een ontbrekende zonmeting ontbreken.
function sunIsDown(t){
  const n=t/86400000-10957.5,rad=Math.PI/180,g=(357.528+0.9856003*n)*rad,l=(280.46+0.9856474*n+1.915*Math.sin(g)+0.02*Math.sin(2*g))*rad,e=23.439*rad;
  const dec=Math.asin(Math.sin(e)*Math.sin(l)),ra=Math.atan2(Math.cos(e)*Math.sin(l),Math.cos(l)),sidereal=(280.46062+360.98564737*n+5.2)*rad;
  return Math.sin(52.1*rad)*Math.sin(dec)+Math.cos(52.1*rad)*Math.cos(dec)*Math.cos(sidereal-ra)<Math.sin(-2*rad);
}
module.exports={sunIsDown};
