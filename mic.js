'use strict';
const button=document.getElementById('start'),status=document.getElementById('status'),hint=document.getElementById('hint'),level=document.getElementById('level'),db=document.getElementById('db');
const params=new URLSearchParams(location.hash.slice(1)),key=params.get('key')||'',host=params.get('host')||'';
function validHost(h){const m=h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3}):(\d{1,5})$/);if(!m)return false;const [a,b,c,d,p]=m.slice(1).map(Number);return [a,b,c,d].every(v=>v<=255)&&p>0&&p<=65535&&(a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168));}
const valid=validHost(host)&&/^[a-f0-9]{64}$/i.test(key);
const fromHex=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
function nonce(challenge,seq){const n=new Uint8Array(12);n.set(challenge);new DataView(n.buffer).setUint32(8,seq);return n;}
let cryptoKey,challenge;
const stats=document.getElementById('stats');
let ws,stream,ctx,node,source,muted,gen=0,active=false,lastMeter=0,lastAck=0,watch;
function reset(message){
  gen++;active=false;clearInterval(watch);watch=undefined;
  if(node){node.port.onmessage=null;node.disconnect();node=null;}
  if(source){source.disconnect();source=null;}
  if(muted){muted.disconnect();muted=null;}
  if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}
  if(ctx){ctx.close().catch(()=>{});ctx=null;}
  if(ws){ws.onclose=null;ws.onerror=null;ws.close();ws=null;}
  button.disabled=false;button.textContent='Activar micrófono';button.dataset.active='false';status.textContent='Sin conectar';
  stats.textContent='PCM 48 kHz · Sin compresión';level.style.width='0%';db.textContent='−60 dB';hint.textContent=message||'Micrófono detenido.';
}
function connected(socket){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('La PC no responde. Revisá el permiso de red local.')),15000);
    let authenticated=false;
    socket.onmessage=async e=>{
      try{
        if(!authenticated){
          if(typeof e.data!=='string'||!/^[a-f0-9]{16}$/i.test(e.data))throw Error('Respuesta inválida');
          challenge=fromHex(e.data);
          const auth=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce(challenge,0xffffffff)},cryptoKey,new Uint8Array(0));
          authenticated=true;socket.send(auth);return;
        }
        clearTimeout(timer);if(e.data==='ok')resolve();else reject(Error(String(e.data)));
      }catch(error){clearTimeout(timer);reject(error);}
    };
    socket.onerror=()=>{clearTimeout(timer);reject(Error('Permití acceso a la red local. Usá Brave o Chrome actualizado y la misma Wi-Fi.'));};
    socket.onclose=()=>{clearTimeout(timer);reject(Error('Conexión cerrada.'));};
  });
}
async function start(){
  if(active){reset();return;}
  if(!window.isSecureContext||!navigator.mediaDevices){hint.textContent='El navegador no confía en HTTPS. Abrí el enlace HTTPS de GitHub Pages.';return;}
  if(!valid){hint.textContent='Volvé a escanear el QR de conexión en la PC.';return;}
  if(!window.AudioContext||!window.AudioWorkletNode){hint.textContent='Este navegador no admite captura de audio moderna.';return;}
  const id=++gen;active=true;button.textContent='Cancelar';button.dataset.active='true';status.textContent='Conectando…';
  try{
    ctx=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
    await ctx.resume();if(id!==gen)return;
    const input=await navigator.mediaDevices.getUserMedia({video:false,audio:{channelCount:{ideal:1},sampleRate:{ideal:48000},latency:{ideal:0.01},echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    if(id!==gen){input.getTracks().forEach(t=>t.stop());return;}stream=input;
    await ctx.audioWorklet.addModule('./worklet.js?v=081');if(id!==gen)return;
    cryptoKey=await crypto.subtle.importKey('raw',fromHex(key),{name:'AES-GCM'},false,['encrypt']);if(id!==gen)return;
    const socket=new WebSocket('ws://'+host+'/audio');ws=socket;await connected(socket);if(id!==gen)return;
    const sent=new Map();let rtt=0,localDrops=0,previousSeq=-1,creditDrops=0,queueDrops=0,socketDrops=0,maxAge=0,cryptoMax=0,sentCount=0;
    socket.onmessage=e=>{
      if(typeof e.data!=='string')return;
      if(e.data==='ack'||e.data.startsWith('ack:'))lastAck=performance.now();
      if(e.data.startsWith('ack:')){
        const [,seq,jitter,output,missing,received,late]=e.data.split(':').map((v,i)=>i===0?v:Number(v));
        const t=sent.get(seq);
        if(t!==undefined){const v=performance.now()-t;rtt=rtt?0.8*rtt+0.2*v:v;}
        for(const n of sent.keys()){if(n<=seq)sent.delete(n);}
        stats.textContent='RTT '+Math.round(rtt)+' ms · búfer PC '+(jitter+output)+' ms · enviados '+sentCount+' · descartes móvil '+localDrops+' (crédito '+creditDrops+', cola '+queueDrops+', socket '+socketDrops+') · PC '+(missing+late)+' · edad '+Math.round(maxAge)+' ms · cifrado '+Math.round(cryptoMax)+' ms';
      }
    };
    socket.onclose=()=>{if(id===gen)reset('Se cerró la conexión con la PC.');};
    socket.onerror=()=>{if(id===gen)reset('Error de red.');};
    source=ctx.createMediaStreamSource(stream);node=new AudioWorkletNode(ctx,'karaoke-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});muted=ctx.createGain();muted.gain.value=0;
    source.connect(node);node.connect(muted);muted.connect(ctx.destination);
    stream.getAudioTracks().forEach(t=>t.onended=()=>{if(id===gen)reset('El micrófono dejó de estar disponible.');});
    lastAck=performance.now();lastMeter=0;watch=setInterval(()=>{if(id===gen&&performance.now()-lastAck>5000)reset('La PC dejó de responder.');},1000);
    const captureNode=node;
    const captureCtx=ctx;
    const captureKey=cryptoKey;
    const captureChallenge=challenge;
    let chain=Promise.resolve(),lastUi=0;
    captureNode.port.onmessage=e=>{
      const {seq,pcm,captured}=e.data;
      const queued=performance.now();
      if(previousSeq>=0&&seq>previousSeq+1){localDrops+=seq-previousSeq-1;creditDrops+=seq-previousSeq-1;}
      previousSeq=seq;
      // Serial encryption preserves sequence order. Credits bound outstanding frames.
      chain=chain.then(async()=>{
        if(id!==gen||socket.readyState!==WebSocket.OPEN)return;
        const age=Math.max(0,(captureCtx.currentTime-captured)*1000);
        maxAge=Math.max(maxAge,age);
        if(performance.now()-queued>60){localDrops++;queueDrops++;return;}
        if(socket.bufferedAmount>3920||seq>=0xffffffff){localDrops++;socketDrops++;return;}
        const bytes=new ArrayBuffer(960),v=new DataView(bytes);
        for(let i=0;i<480;i++)v.setInt16(i*2,pcm[i],true);
        const begin=performance.now();const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce(captureChallenge,seq)},captureKey,bytes);cryptoMax=Math.max(cryptoMax,performance.now()-begin);
        if(id!==gen||socket.readyState!==WebSocket.OPEN)return;
        if(performance.now()-queued>70){localDrops++;queueDrops++;return;}
        if(socket.bufferedAmount>3920){localDrops++;socketDrops++;return;}
        const buf=new Uint8Array(4+encrypted.byteLength);new DataView(buf.buffer).setUint32(0,seq);buf.set(new Uint8Array(encrypted),4);
        sent.set(seq,performance.now());while(sent.size>100)sent.delete(sent.keys().next().value);
        socket.send(buf);sentCount++;
        const now=performance.now();
        if(now-lastUi>=100){let energy=0;for(const v of pcm)energy+=(v/32768)**2;const d=Math.max(-60,20*Math.log10(Math.max(1e-6,Math.sqrt(energy/pcm.length))));level.style.width=((d+60)/60*100).toFixed(1)+'%';db.textContent=d.toFixed(0)+' dB';lastUi=now;}
      }).catch(()=>{if(id===gen)reset('Error de cifrado o conexión.');}).finally(()=>captureNode.port.postMessage('credit'));
    };
    status.textContent='En directo';button.textContent='Detener micrófono';hint.textContent='Transmitiendo a la PC. Mantené esta página abierta.';
  }catch(e){if(id===gen)reset(e.name==='NotAllowedError'?'Permiso de micrófono denegado.':e.message||'No se pudo activar el micrófono.');}
}
button.addEventListener('click',start);addEventListener('pagehide',()=>reset());document.addEventListener('visibilitychange',()=>{if(document.hidden&&active)reset('Micrófono detenido al salir de la página.');});
if(!window.isSecureContext||!navigator.mediaDevices){button.disabled=true;hint.textContent='Abrí la página HTTPS de Karaoke.';}
else if(!valid){button.disabled=true;hint.textContent='Escaneá el QR de conexión de Karaoke.';}
