import mongoose from 'mongoose'
import { MongoDBSaver } from '@langchain/langgraph-checkpoint-mongodb'
import { ApiError } from '../../utils/http.js'

export function createAiStore(env, connection = mongoose.connection) {
  const coll = (name) => connection.db.collection('arena_ai_' + name)
  const limits = { pitch: env.AI_PITCH_TOKEN_BUDGET ?? 450000, event: env.AI_EVENT_TOKEN_BUDGET ?? 2500000 }

  async function hold(key, amount, limit) {
    if (amount > limit) return false
    try {
      const result = await coll('usage').findOneAndUpdate({
        _id: key, reserved: { $lte: limit - amount },
      }, { $inc: { reserved: amount } }, { upsert: true, returnDocument: 'after' })
      return Boolean(result)
    } catch (error) {
      if (error.code === 11000) {
        const existing = await coll('usage').findOneAndUpdate(
          { _id: key, reserved: { $lte: limit - amount } }, { $inc: { reserved: amount } }, { returnDocument: 'after' },
        )
        return Boolean(existing)
      }
      throw error
    }
  }

  return {
    checkpointer() {
      return new MongoDBSaver({
        client: connection.getClient(), dbName: connection.name,
        checkpointCollectionName: 'arena_ai_checkpoints', checkpointWritesCollectionName: 'arena_ai_checkpoint_writes',
      })
    },
    getControl(pitchId) {
      return coll('controls').findOne({ _id: pitchId })
    },
    async setPaused(pitchId, paused) {
      await coll('controls').updateOne({ _id: pitchId }, { $set: { paused } }, { upsert: true })
    },
    async withLease(pitchId, task) {
      const owner = crypto.randomUUID()
      try {
        const lease = await coll('controls').findOneAndUpdate(
          { _id: pitchId, $or: [{ leaseUntil: { $lte: new Date() } }, { leaseUntil: { $exists: false } }] },
          { $set: { owner, leaseUntil: new Date(Date.now() + 180000) } },
          { upsert: true, returnDocument: 'after' },
        )
        if (!lease) throw new ApiError(409, 'AI_BUSY', 'This pitch is processing another AI action.')
      } catch (error) {
        if (error.code === 11000) throw new ApiError(409, 'AI_BUSY', 'This pitch is processing another AI action.')
        throw error
      }
      try {
        return await task()
      } finally {
        await coll('controls').updateOne({ _id: pitchId, owner }, { $unset: { leaseUntil: '', owner: '' } })
      }
    },
    async reserve({ pitchId, eventId }, amount) {
      const pitchKey = 'pitch:' + pitchId
      const eventKey = eventId && 'event:' + eventId
      if (!await hold(pitchKey, amount, limits.pitch)) return null
      if (eventKey && !await hold(eventKey, amount, limits.event)) {
        await coll('usage').updateOne({ _id: pitchKey }, { $inc: { reserved: -amount } })
        return null
      }
      return async (usage) => {
        if (!Number.isFinite(usage?.totalTokenCount) || usage.totalTokenCount < 0) return
        const input = Math.max(0, usage.promptTokenCount ?? 0)
        const output = Math.max(0, usage.totalTokenCount - input)
        const keys = eventKey ? [pitchKey, eventKey] : [pitchKey]
        await coll('usage').updateMany({ _id: { $in: keys } }, {
          $inc: { reserved: usage.totalTokenCount - amount, input, output },
        })
      }
    },
    async usage(pitchId, scope = 'pitch') {
      const row = await coll('usage').findOne({ _id: scope + ':' + pitchId })
      return { input: row?.input ?? 0, output: row?.output ?? 0 }
    },
    async evaluation(pitchId, sharkId, turn) {
      return coll('evaluations').findOne({ _id: [pitchId, sharkId, turn].join(':') })
    },
    async saveEvaluation(pitchId, sharkId, turn, value) {
      await coll('evaluations').updateOne({ _id: [pitchId, sharkId, turn].join(':') },
        { $setOnInsert: { pitchId, sharkId, turn, value, status: value ? 'evaluated' : 'unavailable', at: new Date() } }, { upsert: true })
    },
  }
}

