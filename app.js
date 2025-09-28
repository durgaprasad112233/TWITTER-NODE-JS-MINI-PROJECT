const express = require('express')
const path = require('path')

const {open} = require('sqlite')
const sqlite3 = require('sqlite3')
const app = express()
const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')
app.use(express.json())

const dbPath = path.join(__dirname, 'twitterClone.db')

let db = null

const initializeDBAndServer = async () => {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    })
    app.listen(3000, () => {
      console.log('Server Running at http://localhost:3000/')
    })
  } catch (e) {
    console.log(`DB Error: ${e.message}`)
    process.exit(1)
  }
}

initializeDBAndServer()

const getFollowingIds = async username => {
  const getFollowingQuery = `
    SELECT following_user_id FROM follower INNER JOIN user ON user.user_id = follower.follower_user_id
    WHERE user.username = '${username}';`
  const followingPeople = await db.all(getFollowingQuery)
  const arrayOfIds = followingPeople.map(eachUser => eachUser.following_user_id)
  return arrayOfIds
}

const authentication = (request, response, next) => {
  let jwtToken
  const authHeader = request.headers['authorization']
  if (authHeader) {
    jwtToken = authHeader.split(' ')[1]
  }
  if (jwtToken) {
    jwt.verify(jwtToken, 'SECRET_KEY', (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.username = payload.username
        request.userId = payload.userId
        next()
      }
    })
  } else {
    response.status(401)
    response.send('Invalid JWT Token')
  }
}

const tweetAcess = async (request, response, next) => {
  const {userId} = request
  const {tweetId} = request.params
  const getTweetQuery = `
    SELECT * FROM tweet INNER JOIN follower ON tweet.user_id = follower.following_user_id
    WHERE tweet.tweet_id = '${tweetId}' AND follower_user_id = '${userId}';`
  const tweet = await db.get(getTweetQuery)
  if (tweet === undefined) {
    response.status(401)
    response.send('Invalid Request')
  } else {
    next()
  }
}

//API 1
app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body
  const selectUserQuery = `
    SELECT * FROM user WHERE username = '${username}';`
  const userDetails = await db.get(selectUserQuery)

  if (userDetails !== undefined) {
    response.status(400)
    response.send('User already exists')
  } else {
    if (password.length < 6) {
      response.status(400)
      response.send('Password is too short')
    } else {
      const hashedPassword = await bcrypt.hash(password, 10)
      const createUser = `INSERT INTO user(username, password, name, gender)
            VALUES ('${username}', '${password}', '${name}', '${gender}');`
      await db.run(createUser)
      response.send('User created successfully')
    }
  }
})

//API 2
app.post('/login/', async (request, response) => {
  const {username, password} = request.body
  const getUserQuery = `
    SELECT * FROM user WHERE username = '${username}';`
  const userDbDetails = await db.get(getUserQuery)

  if (userDbDetails !== undefined) {
    const passwordCorrect = await bcrypt.compare(
      password,
      userDbDetails.password,
    )
    if (passwordCorrect) {
      const payload = {username, userId: userDbDetails.user_id}
      const jwtToken = jwt.sign(payload, 'SECRET_KEY')
      response.send({jwtToken})
    } else {
      response.status(400)
      response.send('Invalid password')
    }
  } else {
    response.status(400)
    response.send('Invalid user')
  }
})

app.get('/user/tweets/feed/', authentication, async (request, response) => {
  const {username} = request
  const followingPeopleIds = await getFollowingIds(username)
  const getTweets = `
    SELECT username,tweet,date_time AS dateTime FROM user INNER JOIN tweet ON user.user_id = tweet.user_id WHERE 
    user.user_id IN (${followingPeopleIds}) ORDER BY date_time DESC LIMIT 4;`
  const tweets = await db.all(getTweets)
  response.send(tweets)
})

app.get('/user/following/', authentication, async (request, response) => {
  const {username, userId} = request
  const getFollowing = `
    SELECT name FROM follower INNER JOIN user ON user.user_id = follower.following_user_id
    WHERE follower_user_id = '${userId}';`
  const followingPeople = await db.all(getFollowing)
  response.send(followingPeople)
})

app.get('/user/followers', authentication, async (request, response) => {
  const {username, userId} = request
  const getFollowers = `
    SELECT DISTINCT name FROM follower INNER JOIN user ON user.user_id = follower.follower_user_id
    WHERE following_user_id = '${userId}';`
  const followers = await db.all(getFollowers)
  response.send(followers)
})

app.get('/tweets/:tweetId/', authentication, async (request, response) => {
  const {username, userId} = request
  const {tweetId} = request.params
  const getTweet = `
    SELECT tweet, (SELECT COUNT() FROM Like WHERE tweet_id = '${tweetId}') AS likes,
    (SELECT COUNT() FROM reply WHERE tweet_id = '${tweetId}') AS replies,
    date_time AS dateTime FROM tweet WHERE tweet.tweet_id = '${tweetId}';`
  const tweet = await db.get(getTweet)
  response.send(tweet)
})

app.get(
  '/tweets/:tweetId/likes/',
  authentication,
  async (request, response) => {
    const {tweetId} = request.params
    const getLikes = `
    SELECT username FROM user INNER JOIN like ON user.user_id = like.user_id
    WHERE tweet_id = '${tweetId}';`
    const likedUsers = await db.all(getLikes)
    const usersArray = likedUsers.map(eachUser => eachUser.username)
    response.send({likes: usersArray})
  },
)

app.get(
  '/tweets/:tweetId/replies/',
  authentication,
  async (request, response) => {
    const {tweetId} = request.params
    const getReplies = `
    SELECT name, reply FROM user INNER JOIN reply ON user.user_id = reply.user_id WHERE tweet_id = '${tweetId}';`
    const replied = await db.all(getReplies)
    response.send({replies: replied})
  },
)

app.get('/user/tweets/', authentication, async (request, response) => {
  const {userId} = request
  const getTweetsQuery = `
    SELECT tweet, COUNT(DISTINCT like_id) AS likes, COUNT(DISTINCT reply_id) AS replies,
    date_time AS dateTime FROM tweet LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id LEFT JOIN like ON tweet.tweet_id = like.tweet_id
    WHERE tweet.user_id = ${userId} GROUP BY tweet.tweet_id;`
  const tweets = await db.all(getTweetsQuery)
  response.send(tweets)
})

app.post('/user/tweets/', authentication, async (request, response) => {
  const {tweet} = request.body
  const userId = parseInt(request.userId)
  const dateTime = new Date().toJSON().substring(0, 19).replace('T', ' ')
  const createTweet = `
    INSERT INTO tweet(tweet,user_id,date_time) VALUES('${tweet}', '${userId}', '${dateTime}');`
  await db.run(createTweet)
  response.send('Created a Tweet')
})

app.delete('/tweets/:tweetId', authentication, async (request, response) => {
  const {tweetId} = request.params
  const {userId} = request
  const query = `SELECT * FROM tweet WHERE user_id = '${userId}' AND tweet_id = '${tweetId}';`
  const tweet = await db.get(query)
  console.log(tweet)
  if (tweet === undefined) {
    response.status(401)
    response.send('Invalid Request')
  } else {
    const deleteTweet = `DELETE FROM tweet WHERE tweet_id = '${tweetId}';`
    await db.run(deleteTweet)
    response.send('Tweet Removed')
  }
})

module.exports = app
