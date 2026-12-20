const os = require('node:os');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {powershell, rates, shellEnv} = require('./core.cjs');

function cpuSample() {
  let idle=0,total=0;
  for(const {times} of os.cpus()) {
    idle+=times.idle;
    for (const t of Object.values(times)) total+=t;
  }
  return {idle,total};
}
function monitor(publish) {
  let prev=cpuSample(), counters, last=0, net=null;
  // Local adapter byte counters only. No connectivity probes or packet capture.
  const command=`$ErrorActionPreference='Stop'; while ($true) {
    [long]$rx=0; [long]$tx=0
    foreach ($n in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
      if ($n.OperationalStatus -eq 'Up' -and $n.NetworkInterfaceType -ne 'Loopback') {
        $s=$n.GetIPStatistics(); $rx+=$s.BytesReceived; $tx+=$s.BytesSent
      }
    }
    [Console]::WriteLine("$rx,$tx"); Start-Sleep -Milliseconds 1500
  }`;
  const reader=spawn(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],{
    windowsHide:true,stdio:['ignore','pipe','ignore'],env:shellEnv()
  });
  reader.on('error',()=>{net=null;});
  const lines=createInterface({input:reader.stdout});
  lines.on('line',line=>{
    if (!/^\d+,\d+$/.test(line)) return;
    const next=line.split(',').map(Number), now=performance.now();
    net=rates(counters,next,now-last); counters=next; last=now;
  });
  const timer=setInterval(()=>{
    const cur=cpuSample(), elapsed=cur.total-prev.total;
    const cpu=elapsed>0?Math.round(100*(1-(cur.idle-prev.idle)/elapsed)):null;
    prev=cur;
    publish({cpu,ram:Math.round(100*(1-os.freemem()/os.totalmem())),net:performance.now()-last<5000?net:null});
  },1000);
  return ()=>{clearInterval(timer);lines.close();if(reader.exitCode===null) reader.kill();};
}
module.exports={monitor};
