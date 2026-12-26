# Creates the Windows task "DeadEarth Weekly PDF" (run it once, from the project folder):
#   powershell -ExecutionPolicy Bypass -File scripts\install-weekly-pdf-task.ps1
# Every Saturday 20:05 (this PC's time) it runs `node scripts\weekly-pdf-run.mjs --publish`, and repeats every hour for 10 hours
# until the week is built, uploaded and READY (a week that is done is skipped). The host then sends it Sunday 09:00 UTC.
# If the PC is off at that time the task runs as soon as the PC is on again. Log: dist-pdf\weekly-pdf.log
# Remove it with:  Unregister-ScheduledTask -TaskName 'DeadEarth Weekly PDF' -Confirm:$false
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
$name = 'DeadEarth Weekly PDF'

$action  = New-ScheduledTaskAction -Execute $node -Argument 'scripts\weekly-pdf-run.mjs --publish' -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Saturday -At '20:05'
$repeat  = New-ScheduledTaskTrigger -Once -At '20:05' -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Hours 10)
$trigger.Repetition = $repeat.Repetition
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -WakeToRun -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)

Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force `
  -Description 'Saturday night: build the weekly PDFs (EN/FA/AR), upload them to the host and mark READY. The host cron sends them Sunday 09:00 UTC.' | Out-Null

$info = Get-ScheduledTaskInfo -TaskName $name
Write-Host "Task '$name' created. Next run: $($info.NextRunTime)"
