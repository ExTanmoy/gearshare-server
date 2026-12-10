import express from 'express'
import { MongoClient } from 'mongodb';
import 'dotenv/config'
import cors from "cors"


const app = express()
const port = process.env.PORT || 8000;

app.use(cors())


const client = new MongoClient(process.env.MONGODB_URI);

export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}

const mongoClient = await connectToMongoDB();
const db = mongoClient.db("gearshare")



// Basic API
app.get("/", (req, res) => {
  res.send({
    message: "Gearshare API is running.",
    status: "ok",
  });
});

// Start server
app.listen(port, () => {
  console.log(`Gearshare API is running on port ${port}`);
});

export default app;   