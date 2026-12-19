# Run only in a dedicated 64-bit Windows PowerShell process started by build.cjs.
$ErrorActionPreference = 'Stop'
if (-not $env:BUILD_JOB_NODE -or -not $env:BUILD_JOB_ARGS -or [IntPtr]::Size -ne 8) {
  throw 'Use node build.cjs <executable> [args...] on x64 Windows.'
}
$gate = [Threading.Mutex]::new($false, 'Local\CodexDesktopBuildBudget_v1')
try { $held = $gate.WaitOne(0) } catch [Threading.AbandonedMutexException] { $held = $true }
if (!$held) { [Console]::Error.WriteLine('Another local build is running.'); exit 75 }

# A non-inheritable handle ties all descendants to this supervisor, including on timeout.
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class BuildJob {
    [StructLayout(LayoutKind.Sequential)]
    struct Limits {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
        public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
    }
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool QueryInformationJobObject(IntPtr job, int kind, out Limits limits, int size, IntPtr result);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    static IntPtr job;
    static readonly int size = Marshal.SizeOf(typeof(Limits));
    public static void Start(ulong mib) {
        job = CreateJobObject(IntPtr.Zero, null);
        // KILL_ON_JOB_CLOSE | JOB_MEMORY | PRIORITY_CLASS
        var limits = new Limits { Flags = 0x2000 | 0x200 | 0x20,
            JobMemory = new UIntPtr(mib << 20), PriorityClass = 0x4000 };
        if (job == IntPtr.Zero || !SetInformationJobObject(job, 9, ref limits, size) ||
            !AssignProcessToJobObject(job, Process.GetCurrentProcess().Handle))
            throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    public static ulong PeakMiB() {
        Limits current;
        if (!QueryInformationJobObject(job, 9, out current, size, IntPtr.Zero))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        return current.PeakJob.ToUInt64() >> 20;
    }
}
'@
$limit = [int]$env:BUILD_JOB_MIB
if ($limit -lt 512 -or $limit -gt 6144) { throw 'Invalid job budget' }
[BuildJob]::Start($limit)
& $env:BUILD_JOB_NODE (Join-Path $PSScriptRoot 'build.cjs') --supervise
$result = $LASTEXITCODE
[Console]::Error.WriteLine("Build peak $([BuildJob]::PeakMiB()) MiB, limit $limit MiB.")
# Hold the gate and job until process exit, including unsuccessful child exits.
[GC]::KeepAlive($gate)
exit $result
