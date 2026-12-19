import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
  DeleteCommand,
  ScanCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";

export const REGION = process.env.AWS_REGION || "ap-south-1";

export const TABLES = {
  users: process.env.USERS_TABLE || "BlanketRun_Users",
  needs: process.env.NEEDS_TABLE || "BlanketRun_Needs",
  donations: process.env.DONATIONS_TABLE || "BlanketRun_Donations",
  deliveries: process.env.DELIVERIES_TABLE || "BlanketRun_Deliveries",
  stats: process.env.STATS_TABLE || "BlanketRun_Stats",
};

export const KEYS = {
  users: "userId",
  needs: "needId",
  donations: "donationId",
  deliveries: "deliveryId",
  stats: "statKey",
};

export const rawClient = new DynamoDBClient({
  region: REGION,
  maxAttempts: 3,
  ...(process.env.DYNAMODB_ENDPOINT ? { endpoint: process.env.DYNAMODB_ENDPOINT } : {}),
});

export const ddb = DynamoDBDocumentClient.from(rawClient, {
  marshallOptions: { removeUndefinedValues: true, convertEmptyValues: false },
});

/** Strongly consistent single-item read. Returns the item or null. */
export async function getItem(table, key) {
  const res = await ddb.send(
    new GetCommand({ TableName: TABLES[table], Key: { [KEYS[table]]: key }, ConsistentRead: true })
  );
  return res.Item ?? null;
}

export async function putItem(table, item, conditionExpression) {
  await ddb.send(
    new PutCommand({
      TableName: TABLES[table],
      Item: item,
      ...(conditionExpression ? { ConditionExpression: conditionExpression } : {}),
    })
  );
  return item;
}

export async function deleteItem(table, key) {
  await ddb.send(new DeleteCommand({ TableName: TABLES[table], Key: { [KEYS[table]]: key } }));
}


export async function scanAll(table, filter) {
  const items = [];
  let ExclusiveStartKey;
  do {
    const res = await ddb.send(
      new ScanCommand({ TableName: TABLES[table], ExclusiveStartKey, ConsistentRead: true })
    );
    for (const it of res.Items ?? []) if (!filter || filter(it)) items.push(it);
    ExclusiveStartKey = res.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

export async function update(params) {
  const res = await ddb.send(new UpdateCommand({ ReturnValues: "ALL_NEW", ...params }));
  return res.Attributes ?? null;
}

export async function transactWrite(items) {
  await ddb.send(new TransactWriteCommand({ TransactItems: items }));
}

export function statsAddTransactItem(statKey, deltas) {
  const names = {};
  const values = {};
  const parts = [];
  Object.entries(deltas).forEach(([field, delta], i) => {
    names[`#f${i}`] = field;
    values[`:d${i}`] = delta;
    parts.push(`#f${i} :d${i}`);
  });
  return {
    Update: {
      TableName: TABLES.stats,
      Key: { statKey },
      UpdateExpression: `ADD ${parts.join(", ")}`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    },
  };
}

export const cityStatKey = (city) => `CITY#${String(city ?? "").trim().toLowerCase()}`;


export async function bumpStats(city, deltas) {
  const keys = ["GLOBAL"];
  if (city) keys.push(cityStatKey(city));
  await Promise.all(
    keys.map(async (statKey) => {
      try {
        const { Update } = statsAddTransactItem(statKey, deltas);
        await ddb.send(new UpdateCommand(Update));
      } catch (err) {
        console.error("Stats update failed", statKey, deltas, err?.name, err?.message);
      }
    })
  );
}


export function isConflictError(err) {
  return (
    err?.name === "TransactionCanceledException" ||
    err?.name === "ConditionalCheckFailedException" ||
    err?.name === "TransactionConflictException"
  );
}

export function cancellationCodes(err) {
  return (err?.CancellationReasons ?? []).map((r) => r?.Code ?? "None");
}
