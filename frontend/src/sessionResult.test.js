import test from 'node:test'
import assert from 'node:assert/strict'
import {observeLine,finishSession,resultLabel,supportText} from './sessionResult.js'

test('Java warnings never override process exit or cancellation',()=>{
  const s={phase:'preparing',warnings:0}
  observeLine(s,'Сеть недоступна. Использую сохранённый файл manifest.json.')
  assert.equal(resultLabel(s,true),'Используем сохранённые данные')
  observeLine(s,'[main/WARN] java.lang.NoClassDefFoundError: Example')
  finishSession(s,{phase:'exited',started:1})
  assert.equal(s.warnings,1)
  assert.equal(resultLabel(s,true),'Игра завершена')
  for(const [phase,started,message] of [
    ['blocked',null,'Dependencies required'],['cancelled',null,'Launch cancelled'],['cancelled',3,'Game stopped'],
    ['failed',null,'Minecraft failed to start'],['failed',3,'Game exited with an error']
  ]){
    const row={}
    finishSession(row,{phase,started})
    assert.equal(resultLabel(row,false),message)
  }
})
test('sharing removes paths, tokens, identifiers, full URLs and logins',()=>{
 const sample='[WARN] Missing class\nC:\\Users\\Fixture Owner\\Games\\mods\nAuthorization: Bearer abcXYZ\nusername=player1\nhttps://fixture.invalid/?token=xyz\n{"accessToken":"secretValue"}\n12345678-0000-abcd-0000-000000000000\n/home/player/mod'
 const clean=supportText(sample)
 assert.doesNotMatch(clean,/Fixture|Owner|abcXYZ|player|fixture|xyz|secretValue|12345678/i)
 assert.match(clean,/Missing class/)
})
