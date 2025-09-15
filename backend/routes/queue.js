const express = require('express');
const router = express.Router();
const blockchainService = require('../src/services/blockchainService');

// Join queue for a train
router.post('/join', async (req, res) => {
  try {
    const { userAddress, trainId } = req.body;

    if (!userAddress || !trainId) {
      return res.status(400).json({
        error: 'userAddress and trainId are required'
      });
    }

    if (!blockchainService.isValidAddress(userAddress)) {
      return res.status(400).json({
        error: 'Invalid user address'
      });
    }

    const result = await blockchainService.joinQueue(userAddress, trainId);

    res.status(200).json({
      success: true,
      transactionHash: result.transactionHash,
      message: 'Successfully joined queue',
      serverId: result.serverId
    });
  } catch (error) {
    console.error('Error in join queue:', error);
    res.status(500).json({ error: error.message || 'Failed to join queue' });
  }
});

// Leave queue for a train
router.post('/leave', async (req, res) => {
  try {
    const { userAddress, trainId } = req.body;

    if (!userAddress || !trainId) {
      return res.status(400).json({ error: 'userAddress and trainId are required' });
    }

    if (!blockchainService.isValidAddress(userAddress)) {
      return res.status(400).json({ error: 'Invalid user address' });
    }

    const result = await blockchainService.leaveQueue(userAddress, trainId);
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    console.error('Error in leave queue:', error);
    res.status(500).json({ error: error.message || 'Failed to leave queue' });
  }
});

// Get queue position for user
router.get('/position/:userAddress/:trainId', async (req, res) => {
  try {
    const { userAddress, trainId } = req.params;

    if (!blockchainService.isValidAddress(userAddress)) {
      return res.status(400).json({
        error: 'Invalid user address'
      });
    }

    const position = await blockchainService.getQueuePosition(userAddress, trainId);

    res.status(200).json({
      position,
      inQueue: position > 0
    });
  } catch (error) {
    console.error('Error getting queue position:', error);
    res.status(500).json({
      error: error.message || 'Failed to get queue position'
    });
  }
});

router.get('/status/:userAddress/:trainId', async (req, res) => {
  try {
    // Prevent any caching of queue status responses
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    const { userAddress, trainId } = req.params;
    // This endpoint now drives the queue simulation.
    const queueStatus = await blockchainService.processAndGetQueueStatus(userAddress, trainId);
    res.status(200).json(queueStatus);
  } catch (error) {
    console.error('Error getting queue status:', error);
    res.status(500).json({ error: error.message || 'Failed to get queue status' });
  }
});

// Monitoring: server load stats
router.get('/servers', async (_req, res) => {
  try {
    return res.status(200).json({ servers: blockchainService.getServerStats() });
  } catch (error) {
    console.error('Error getting server stats:', error);
    res.status(500).json({ error: error.message || 'Failed to get server stats' });
  }
});

// Trigger a rebalance across servers (best effort)
router.post('/rebalance', async (_req, res) => {
  try {
    const stats = blockchainService.rebalanceServers();
    return res.status(200).json({ servers: stats });
  } catch (error) {
    console.error('Error rebalancing servers:', error);
    res.status(500).json({ error: error.message || 'Failed to rebalance servers' });
  }
});

// Slot histogram for a train
router.get('/slots/:trainId', async (req, res) => {
  try {
    const { trainId } = req.params;
    const stats = blockchainService.getSlotStats(trainId);
    return res.status(200).json(stats);
  } catch (error) {
    console.error('Error getting slot stats:', error);
    res.status(500).json({ error: error.message || 'Failed to get slot stats' });
  }
});

// Add bot users to a train queue
router.post('/add-bots', async (req, res) => {
  try {
    const { trainId, count, ahead } = req.body;
    if (!trainId) {
      return res.status(400).json({ error: 'trainId is required' });
    }
    const n = Math.max(1, Math.min(parseInt(count || 1, 10), 1000));
    const result = blockchainService.addBots(trainId, n, !!ahead);
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    console.error('Error adding bots:', error);
    res.status(500).json({ error: error.message || 'Failed to add bots' });
  }
});

// Remove bot users from a train queue
router.post('/remove-bots', async (req, res) => {
  try {
    const { trainId, count, fromFront } = req.body;
    if (!trainId) {
      return res.status(400).json({ error: 'trainId is required' });
    }
    const n = Math.max(1, Math.min(parseInt(count || 1, 10), 1000));
    const result = blockchainService.removeBots(trainId, n, !!fromFront);
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    console.error('Error removing bots:', error);
    res.status(500).json({ error: error.message || 'Failed to remove bots' });
  }
});

// Clear the entire queue for a train
router.post('/clear', async (req, res) => {
  try {
    const { trainId } = req.body;
    if (!trainId) {
      return res.status(400).json({ error: 'trainId is required' });
    }
    const result = blockchainService.clearQueue(trainId);
    res.status(200).json({ success: true, ...result });
  } catch (error) {
    console.error('Error clearing queue:', error);
    res.status(500).json({ error: error.message || 'Failed to clear queue' });
  }
});

// Get queue information for a train
router.get('/info/:trainId', async (req, res) => {
  try {
    // Prevent caching here as well
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    const { trainId } = req.params;

    // This endpoint will now advance the queue
    const queueInfo = await blockchainService.getQueueInfo(trainId);

    res.status(200).json(queueInfo);
  } catch (error) {
    console.error('Error getting queue info:', error);
    res.status(500).json({
      error: error.message || 'Failed to get queue info'
    });
  }
});

// Get number of people ahead in queue
router.get('/ahead/:userAddress/:trainId', async (req, res) => {
  try {
    const { userAddress, trainId } = req.params;

    if (!blockchainService.isValidAddress(userAddress)) {
      return res.status(400).json({
        error: 'Invalid user address'
      });
    }

    const peopleAhead = await blockchainService.getPeopleAhead(userAddress, trainId);

    res.status(200).json({
      peopleAhead,
      estimatedWaitTime: peopleAhead * 600 // Assuming 10 minutes per person
    });
  } catch (error) {
    console.error('Error getting people ahead:', error);
    res.status(500).json({
      error: error.message || 'Failed to get people ahead count'
    });
  }
});

// Check if it's user's turn
router.get('/turn/:userAddress/:trainId', async (req, res) => {
  try {
    const { userAddress, trainId } = req.params;

    if (!blockchainService.isValidAddress(userAddress)) {
      return res.status(400).json({
        error: 'Invalid user address'
      });
    }

    const isUserTurn = await blockchainService.isUserTurn(userAddress, trainId);

    res.status(200).json({
      isYourTurn: isUserTurn,
      canBook: isUserTurn
    });
  } catch (error) {
    console.error('Error checking user turn:', error);
    res.status(500).json({
      error: error.message || 'Failed to check user turn'
    });
  }
});

// Get queue status for user across all trains
router.get('/status/:userAddress', async (req, res) => {
  try {
    const { userAddress } = req.params;

    if (!blockchainService.isValidAddress(userAddress)) {
      return res.status(400).json({
        error: 'Invalid user address'
      });
    }

    // This would need to be implemented to check multiple trains
    // For now, return a placeholder
    res.status(200).json({
      queues: [],
      activeTurns: [],
      message: 'Queue status endpoint - to be implemented'
    });
  } catch (error) {
    console.error('Error getting queue status:', error);
    res.status(500).json({
      error: error.message || 'Failed to get queue status'
    });
  }
});

module.exports = router;
