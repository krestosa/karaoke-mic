class KaraokeCapture extends AudioWorkletProcessor {
  constructor(){
    super();this.rate=sampleRate;this.phase=0;this.previous=0;this.frame=new Int16Array(480);
    this.n=0;this.seq=0;this.credits=3;this.port.onmessage=e=>{if(e.data==='credit')this.credits=Math.min(3,this.credits+1);};
  }
  process(inputs){
    const input=inputs[0]&&inputs[0][0];if(!input)return true;
    for(let i=0;i<input.length;i++){
      const v=input[i];this.phase+=48000;
      while(this.phase>=this.rate){
        this.phase-=this.rate;const t=1-this.phase/48000;
        const x=Math.max(-1,Math.min(1,this.previous+(v-this.previous)*t));
        this.frame[this.n++]=Math.round(x*32767);
        if(this.n===480){
          // Only three outstanding blocks, including crypto work. Never grow the message queue.
          if(this.credits>0){const pcm=this.frame;this.credits--;this.port.postMessage({seq:this.seq,pcm,captured:currentTime},[pcm.buffer]);this.frame=new Int16Array(480);}
          this.seq++;this.n=0;
        }
      }
      this.previous=v;
    }
    return true;
  }
}
registerProcessor('karaoke-capture',KaraokeCapture);