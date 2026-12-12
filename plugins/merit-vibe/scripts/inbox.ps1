# Stable identity survives generated title updates. Legacy records remain distinct.
function Get-ConversationKey($record) {
  if ($record.sessionId) { return ([string]$record.source + '|' + [string]$record.sessionId) }
  return ([string]$record.source + '|legacy|' + [string]$record.id)
}
function Get-InboxGroups($items) {
  $groups = [ordered]@{}
  foreach ($record in $items) {
    $source = [string]$record.source
    if (!$source) { $source = 'codex' }
    if (!$groups.Contains($source)) {
      $name = $record.toolName
      if (!$name) { $name = $source }
      $groups[$source] = @{ source = $source; name = $name; conversations = [ordered]@{}; count = 0 }
    }
    $group = $groups[$source]
    $key = Get-ConversationKey $record
    if (!$group.conversations.Contains($key)) { $group.conversations[$key] = @{ key = $key; record = $record; count = 0 } }
    $conversation = $group.conversations[$key]
    $conversation.count++
    if ([string]$record.completedAt -ge [string]$conversation.record.completedAt) { $conversation.record = $record }
    $group.count++
  }
  foreach ($group in $groups.Values) { $group }
}
